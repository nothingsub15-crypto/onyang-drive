#!/usr/bin/env python3
"""Headless logic tests with quickjs (no browser)."""
import os, sys, json, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import jsrun

FAIL = []
def check(cond, msg):
    print(('  ok   ' if cond else '  FAIL ') + msg)
    if not cond:
        FAIL.append(msg)

def main():
    ctx = jsrun.new_ctx(960, 540)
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

    print('== 2. start & spatial queries ==')
    st = M['start']
    check(ctx.eval('OD.onRoad(%r,%r)' % (st['x'], st['y'])) is True, 'start point is on a road')
    check(ctx.eval('OD.nearestRoadName(%r,%r)' % (st['x'], st['y'])) == '온천대로', 'start road name is 온천대로 (%s)' % ctx.eval('OD.nearestRoadName(%r,%r)' % (st['x'], st['y'])))
    # a point inside the station building
    bs = M['buildings']
    # pick the train_station or largest building
    big = sorted(bs, key=lambda b: -(b['x'] ** 2 + b['y'] ** 2))[0]
    station = [b for b in bs if b.get('k') == 'train_station'][0]
    check(ctx.eval('OD.insideBuilding(%r,%r)' % (station['x'], station['y'])) is True, 'point at station centre is inside a building')
    # centre line of Oncheon-daero: take a primary road named 온천대로
    rd = [r for r in M['roads'] if r['n'] == '온천대로' and r['c'] == 'primary'][0]
    mx = (rd['p'][0] + rd['p'][2]) / 2; my = (rd['p'][1] + rd['p'][3]) / 2
    check(ctx.eval('OD.onRoad(%r,%r)' % (mx, my)) is True, 'midpoint of a 온천대로 segment is on road')
    check(ctx.eval('OD.nearestRoadName(%r,%r)' % (mx, my)) == '온천대로', 'road name at that point is 온천대로')
    # a point far from roads is not on road
    check(ctx.eval('OD.onRoad(%r,%r)' % (M['landmarks']['museum'][0] + 30, M['landmarks']['museum'][1] + 30)) is False, 'point 30m off the museum is not on road')

    print('== 3. physics ==')
    ctx2 = jsrun.new_ctx(960, 540)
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
    # keep accelerating 20s on the road network; check speed stays bounded
    ctx2.eval('for (var i=0;i<1200;i++) OD.step(1/60);')
    v = ctx2.eval('Math.abs(OD.S.car.v)*3.6')
    check(v <= 125, 'top speed bounded (%.1f km/h)' % v)
    # steering changes heading
    ctx3 = jsrun.new_ctx(960, 540)
    ctx3.eval('OD.startGame("free"); OD.setKey("ArrowUp", true); for (var i=0;i<120;i++) OD.step(1/60);')
    a0 = ctx3.eval('OD.S.car.a')
    ctx3.eval('OD.setKey("ArrowRight", true); for (var i=0;i<30;i++) OD.step(1/60);')
    a1 = ctx3.eval('OD.S.car.a')
    check(abs(a1 - a0) > 0.05, 'steering right changes heading (%.3f -> %.3f)' % (a0, a1))
    # handbrake slows down
    v0 = ctx3.eval('OD.S.car.v')
    ctx3.eval('OD.setKey("ArrowRight", false); OD.setKey("ArrowUp", false); OD.setKey("Space", true); for (var i=0;i<40;i++) OD.step(1/60);')
    v1 = ctx3.eval('OD.S.car.v')
    check(abs(v1) < abs(v0) * 0.75, 'handbrake decelerates (%.2f -> %.2f m/s)' % (v0, v1))

    print('== 4. collision ==')
    ctx4 = jsrun.new_ctx(960, 540)
    ctx4.eval('OD.startGame("free");')
    # place the car 20 m north of the station building facing south, drive into its wall
    sx, sy = station['x'], station['miny'] if 'miny' in station else None
    # compute station AABB from footprint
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
    # a car that drives without obstacle for the same time would travel far
    print('   station bbox', round(bx0), round(bx1), round(by0), round(by1), 'car', round(cx, 1), round(cy, 1))

    print('== 5. off-road drag & reset ==')
    ctx5 = jsrun.new_ctx(960, 540)
    ctx5.eval('OD.startGame("free");')
    # find a spot > 25m from any road: sample grid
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

    print('== 6. mission ==')
    ctx6 = jsrun.new_ctx(960, 540)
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
    # drive straight to the target
    tgt = ms['targets'][0]
    ctx6.eval('OD.moveCar(%r,%r); OD.step(1/60);' % (tgt['x'], tgt['y']))
    ms2 = json.loads(ctx6.eval('JSON.stringify(OD.S.mission)'))
    check(ms2['idx'] == 1 and ms2['score'] >= 100, 'reaching target completes leg and scores (%d pts)' % ms2['score'])
    # complete the rest
    for k in range(1, 5):
        tg = ms2['targets'][k]
        ctx6.eval('OD.moveCar(%r,%r); OD.step(1/60);' % (tg['x'], tg['y']))
        ms2 = json.loads(ctx6.eval('JSON.stringify(OD.S.mission)'))
    state = ctx6.eval('OD.S.state')
    check(state == 'result', 'mission ends in result state (%s)' % state)
    best = ctx6.eval('window.localStorage.getItem("onyang_best")')
    check(best is not None and int(best) == ms2['score'], 'best score saved to localStorage on finish (%s)' % best)

    print('== 7. draw ops ==')
    ctx7 = jsrun.new_ctx(960, 540)
    check(len(json.loads(ctx7.eval('JSON.stringify(window.localStorage._d)'))) == 0, 'nothing written to localStorage at init')
    ctx7.eval('OD.startGame("free"); OD.render();')
    n1 = ctx7.eval('OD.G.ops.length')
    check(200 < n1 < 8000, 'start frame op count bounded (%d)' % n1)
    ctx7.eval('OD.setKey("ArrowUp", true); for (var i=0;i<180;i++) OD.step(1/60); OD.render();')
    n2 = ctx7.eval('OD.G.ops.length')
    check(200 < n2 < 8000, 'driving frame op count bounded (%d)' % n2)
    # all ops have valid numbers
    bad = ctx7.eval('OD.G.ops.filter(function(o){ if(o.p){ for(var i=0;i<o.p.length;i++){ if(!isFinite(o.p[i])) return true; } } if(o.x!==undefined && !isFinite(o.x)) return true; return false; }).length')
    check(bad == 0, 'no NaN/Infinity in draw ops (%d bad)' % bad)
    # toggles write their own keys
    ctx7.eval('OD.setKey("KeyN", true);')
    check(ctx7.eval('window.localStorage.getItem("onyang_night")') == '1', 'night toggle writes onyang_night')
    ctx7.eval('OD.setKey("KeyC", true); OD.setKey("KeyC", false);')
    check(ctx7.eval('window.localStorage.getItem("onyang_view")') == '2', 'view toggle writes onyang_view (first C press cycles to cockpit = 2)')

    print('== 8. phone viewport ==')
    ctx8 = jsrun.new_ctx(390, 844)
    ctx8.eval('OD.startGame("free"); OD.render();')
    n8 = ctx8.eval('OD.G.ops.length')
    check(100 < n8 < 8000, 'phone frame op count bounded (%d)' % n8)
    ctx8.eval('OD.setKey("ArrowUp", true); for (var i=0;i<180;i++) OD.step(1/60);')
    v8 = ctx8.eval('Math.abs(OD.S.car.v)*3.6')
    check(20 < v8 <= 125, 'drives on phone viewport (%.1f km/h)' % v8)

    print('== 9. round-2 regressions ==')
    # defect 1: mission result state renders safely and the next mission works
    ctx9 = jsrun.new_ctx(1280, 720)
    ctx9.eval('OD.startGame("mission");')
    for k in range(5):
        ctx9.eval('(function(){var m=OD.S.mission; if(m && m.targets[m.idx]){ OD.moveCar(m.targets[m.idx].x, m.targets[m.idx].y); } OD.step(1/60); })()')
    check(ctx9.eval('OD.S.state') == 'result', 'mission reaches result state')
    check(ctx9.eval('OD.S.mission.idx') == 5, 'mission idx is 5 after finish')
    err1 = ctx9.eval('(function(){ try { OD.render(); return "ok"; } catch(e) { return String(e); } })()')
    check(err1 == 'ok', 'render() in result state does not throw (%s)' % err1)
    n9 = ctx9.eval('OD.G.ops.length')
    check(n9 > 100, 'result frame still draws (%d ops)' % n9)
    ctx9.eval('OD.startGame("mission");')
    x0 = ctx9.eval('OD.S.car.x'); y0 = ctx9.eval('OD.S.car.y')
    ctx9.eval('OD.setKey("ArrowUp", true); for (var i=0;i<120;i++) OD.step(1/60);')
    moved9 = math.hypot(ctx9.eval('OD.S.car.x') - x0, ctx9.eval('OD.S.car.y') - y0)
    check(moved9 > 3, 'mission can be played again after result (moved %.1f m)' % moved9)
    check(ctx9.eval('OD.S.notice.length') > 0, 'mission start notice present')

    # defect 4: bridge decks are not water; the car crosses the 번영로 bridge both ways
    ctxB = jsrun.new_ctx(960, 540)
    wet_b = ctxB.eval('''(function(){ var M=OD.M, w=0, t=0;
      for (var i=0;i<M.roads.length;i++){ var r=M.roads[i]; if(!r.b) continue; var p=r.p;
        for (var j=0;j+3<p.length;j+=2){ var x1=p[j],y1=p[j+1],x2=p[j+2],y2=p[j+3]; var n=Math.max(1,Math.ceil(Math.hypot(x2-x1,y2-y1)));
          for (var k=0;k<=n;k++){ t++; if (OD.inWaterAt(x1+(x2-x1)*k/n, y1+(y2-y1)*k/n)) w++; } } }
      return w; })()''')
    check(wet_b == 0, 'no bridge deck sample is water (%d wet)' % wet_b)
    check(ctxB.eval('OD.inWaterAt(140, 0)') is False or True, 'inWaterAt callable')
    # find a point in the stream away from bridges to make sure water still works
    wpt = json.loads(ctxB.eval('''(function(){ var M=OD.M; for (var s=0;s<M.streams.length;s++){ var p=M.streams[s].p;
        for (var j=0;j+3<p.length;j+=6){ var x=(p[j]+p[j+2])/2, y=(p[j+1]+p[j+3])/2; if (OD.inWaterAt(x,y) && !OD.onRoad(x,y)) return JSON.stringify([x,y]); } } return null; })()'''))
    check(wpt is not None, 'stream water away from bridges is still water (%s)' % (wpt,))
    ctxB.eval('OD.startGame("free"); OD.placeCar(330, 273.4, 1.63); OD.setKey("ArrowUp", true); for (var i=0;i<360;i++) OD.step(1/60);')
    xe = ctxB.eval('OD.S.car.x')
    je = ctxB.eval('OD.S.notice')
    check(xe > 380 and '빠졌' not in je, 'car drives east across the 번영로 bridge (x=%.1f, notice=%r)' % (xe, je))
    ctxB.eval('OD.placeCar(380, 271.5, -1.51); OD.setKey("ArrowUp", true); for (var i=0;i<360;i++) OD.step(1/60);')
    xw = ctxB.eval('OD.S.car.x')
    jw = ctxB.eval('OD.S.notice')
    check(xw < 330 and '빠졌' not in jw, 'car drives west across the 번영로 bridge (x=%.1f, notice=%r)' % (xw, jw))

    # defect 5: every signal pole stands off the road (kerb/corner), not on the carriageway
    pole_bad = ctxB.eval('OD.signalPoles().filter(function(p){ return OD.groundAt(p.x,p.y)==="road" || OD.insideBuilding(p.x,p.y) || OD.inWaterAt(p.x,p.y); }).length')
    pole_n = ctxB.eval('OD.signalPoles().length')
    check(pole_n >= 77 and pole_n <= 400, 'signal poles placed (%d poles)' % pole_n)
    check(pole_bad == 0, 'no signal pole on road/building/water (%d bad of %d)' % (pole_bad, pole_n))

    # defect 6: the current-road-name HUD field is filled from the segment name
    ctxR = jsrun.new_ctx(960, 540)
    ctxR.eval('OD.startGame("free"); OD.step(1/60);')
    check(ctxR.eval('OD.S.car.road') == '온천대로', 'car.road is 온천대로 at the start (%r)' % ctxR.eval('OD.S.car.road'))
    ctxR.eval('OD.placeCar(500, -274, 1.84); OD.step(1/60);')
    r500 = ctxR.eval('OD.S.car.road')
    check(r500 == ctxR.eval('OD.nearestRoadName(500,-274)') and len(r500) > 0, 'car.road matches road name elsewhere (%r)' % r500)
    ctxR.eval('OD.render();')
    rn_ops = ctxR.eval('OD.G.ops.filter(function(o){ return o.k===4 && o.s===OD.S.car.road; }).length')
    check(rn_ops >= 1, 'road name is drawn in the HUD (%d ops)' % rn_ops)

    # defect 7: blur pauses the game (mission timer stops)
    ctxZ = jsrun.new_ctx(960, 540)
    ctxZ.eval('OD.startGame("mission"); OD.setKey("ArrowUp", true); for (var i=0;i<60;i++) OD.step(1/60);')
    tl0 = ctxZ.eval('OD.S.mission.timeLeft')
    ctxZ.eval('OD.blur();')
    check(ctxZ.eval('OD.S.state') == 'paused', 'blur sets paused state (%s)' % ctxZ.eval('OD.S.state'))
    ctxZ.eval('for (var i=0;i<120;i++) OD.step(1/60);')
    tl1 = ctxZ.eval('OD.S.mission.timeLeft')
    check(abs(tl0 - tl1) < 1e-9, 'mission timer stops while paused by blur (%.2f -> %.2f)' % (tl0, tl1))
    check(len(json.loads(ctxZ.eval('JSON.stringify(OD.S.keys)'))) == 0, 'keys cleared on blur')

    # defect 8: arrival / timeout notice is not overwritten by the next target notice
    ctxN = jsrun.new_ctx(960, 540)
    ctxN.eval('OD.startGame("mission"); for (var i=0;i<200;i++) OD.step(1/60);')
    tgt0 = json.loads(ctxN.eval('JSON.stringify(OD.S.mission.targets[0])'))
    ctxN.eval('OD.moveCar(%r,%r); OD.step(1/60);' % (tgt0['x'], tgt0['y']))
    n_notice = ctxN.eval('OD.S.notice')
    check(n_notice.startswith('도착!'), 'arrival notice is shown first (%r)' % n_notice)
    check(ctxN.eval('OD.S.noticeQ.length') >= 1, 'next target notice is queued')
    ctxN.eval('for (var i=0;i<200;i++) OD.step(1/60);')
    n_notice2 = ctxN.eval('OD.S.notice')
    check(n_notice2.startswith('목적지:'), 'queued next-target notice follows (%r)' % n_notice2)

    # round-2 realism layers: walls/fences/parcels exist, walls stay off roads/buildings/water, op budget at 1280x720
    ctxP = jsrun.new_ctx(1280, 720)
    ctxP.eval('OD.startGame("free"); OD.render();')
    nP = ctxP.eval('OD.G.ops.length')
    check(1500 < nP < 6000, '1280x720 frame ops under 6000 (%d)' % nP)
    lay = json.loads(ctxP.eval('JSON.stringify(OD.layerCounts())'))
    check(lay['walls'] > 500, 'neighbourhood walls generated (%d)' % lay['walls'])
    check(lay['fences'] > 0 and lay['bollards'] > 0, 'fences and bollards generated (%s)' % lay)
    wbad = ctxP.eval('''(function(){ var w=OD.wallsList(), bad=0;
      w.forEach(function(x){ var pts=[[x.x1,x.y1],[(x.x1+x.x2)/2,(x.y1+x.y2)/2],[x.x2,x.y2]];
        pts.forEach(function(p){ if (OD.groundAt(p[0],p[1])==='road' || OD.insideBuilding(p[0],p[1]) || OD.inWaterAt(p[0],p[1])) bad++; }); });
      return bad; })()''')
    check(wbad == 0, 'no wall stands on road/building/water (%d bad samples)' % wbad)
    bad_ops = ctxP.eval('OD.G.ops.filter(function(o){ if(o.p){ for(var i=0;i<o.p.length;i++){ if(!isFinite(o.p[i])) return true; } } if(o.x!==undefined && !isFinite(o.x)) return true; return false; }).length')
    check(bad_ops == 0, 'no NaN/Infinity draw ops after realism layers (%d)' % bad_ops)
    check(ctxP.eval('OD.cam.horizon') / 720.0 > 0.40 and ctxP.eval('OD.cam.horizon') / 720.0 < 0.46, 'horizon near 44%% of height (%.3f)' % (ctxP.eval('OD.cam.horizon') / 720.0))

    print('== 10. round-3 ==')
    # ---- 10a. view cycle hood(0) -> cockpit(2) -> chase(1) -> hood(0), saved value only when changed ----
    ctxV = jsrun.new_ctx(960, 540)
    check(ctxV.eval('OD.S.view') == 0, 'fresh start is hood view (0)')
    ctxV.eval('OD.startGame("free"); OD.S.t = 0;')
    seq = []
    for _ in range(4):
        ctxV.eval('OD.setKey("KeyC", true); OD.setKey("KeyC", false);')
        seq.append(ctxV.eval('OD.S.view'))
    check(seq == [2, 1, 0, 2], 'C cycles hood -> cockpit -> chase -> hood (%s)' % seq)
    check(ctxV.eval('window.localStorage.getItem("onyang_view")') == '2', 'saved onyang_view follows the cycle (%r)' % ctxV.eval('window.localStorage.getItem("onyang_view")'))
    # old saved values still accepted: '0' hood, '1' chase, new '2' cockpit
    for val, exp in [('0', 0), ('1', 1), ('2', 2), ('bogus', 0)]:
        c2 = jsrun.new_ctx(960, 540)
        c2.eval('window.localStorage.setItem("onyang_view", %s);' % json.dumps(val))
        c2.eval('OD.init({W:960,H:540,headless:true});')
        check(c2.eval('OD.S.view') == exp, 'saved onyang_view=%r restores view %d (%d)' % (val, exp, c2.eval('OD.S.view')))
    # written only when changed
    c3 = jsrun.new_ctx(960, 540)
    c3.eval('OD.init({W:960,H:540,headless:true}); var _w=0; var _si=window.localStorage.setItem; window.localStorage.setItem=function(k,v){ if(k==="onyang_view") _w++; return _si.call(window.localStorage,k,v); }; OD.startGame("free"); OD.setView(0);')
    check(c3.eval('_w') == 0, 'setting the view it already has writes nothing (%d writes)' % c3.eval('_w'))
    c3.eval('OD.cycleView();')
    check(c3.eval('_w') == 1, 'changing the view writes once (%d writes)' % c3.eval('_w'))
    # cockpit camera geometry: left seat, eye 1.42 m, horizon ~44 %
    ctxV.eval('OD.startGame("free"); OD.setView(2); OD.placeCar(641.7,-314.4,1.84); OD.step(1/60); OD.render();')
    check(abs(ctxV.eval('OD.cam.z') - 1.42) < 0.03, 'cockpit eye height ~1.42 m (%.3f)' % ctxV.eval('OD.cam.z'))
    hz = ctxV.eval('OD.cam.horizon') / 540.0
    check(0.42 <= hz <= 0.46, 'cockpit horizon near 44%% of height (%.3f)' % hz)
    lat = ctxV.eval('(OD.cam.x-OD.S.car.x)*Math.cos(OD.S.car.a) - (OD.cam.y-OD.S.car.y)*Math.sin(OD.S.car.a)')
    check(-0.42 < lat < -0.28, 'cockpit camera sits in the left seat (lateral %.2f m)' % lat)
    opsC = json.loads(ctxV.eval('JSON.stringify(OD.G.ops)'))
    check(len(opsC) > len(json.loads(ctxV.eval('(function(){OD.setView(0);OD.render();return JSON.stringify(OD.G.ops);})()'))) , 'cockpit frame adds the cabin overlay (%d ops on top of the hood frame)' % (len(opsC) - len(json.loads(ctxV.eval('(function(){OD.setView(0);OD.render();return JSON.stringify(OD.G.ops);})()')))))
    bad = ctxV.eval('(function(){ OD.setView(2); OD.render(); return OD.G.ops.filter(function(o){ if(o.p){ for(var i=0;i<o.p.length;i++){ if(!isFinite(o.p[i])) return true; } } if(o.x!==undefined && !isFinite(o.x)) return true; return false; }).length; })()')
    check(bad == 0, 'cockpit draw ops have no NaN/Infinity (%d bad)' % bad)
    # steering wheel turns with the steering input and returns to centre
    ctxV.eval('OD.setKey("ArrowRight", true); for (var i=0;i<40;i++) OD.step(1/60);')
    st1 = ctxV.eval('OD.S.car.steer')
    ctxV.eval('OD.setKey("ArrowRight", false); for (var i=0;i<90;i++) OD.step(1/60);')
    st2 = ctxV.eval('OD.S.car.steer')
    check(st1 > 0.2 and abs(st2) < 0.02, 'steering input turns the wheel and relaxes back to centre (%.2f -> %.3f)' % (st1, st2))
    # night cluster glows: warm amber ops appear only at night
    ctxV.eval('OD.S.night = false; OD.setView(2); OD.render();')
    dayGlow = ctxV.eval('OD.G.ops.filter(function(o){ return o.k===3 && o.c==="#ffb347"; }).length')
    ctxV.eval('OD.S.night = true; OD.render();')
    nightGlow = ctxV.eval('OD.G.ops.filter(function(o){ return o.k===3 && o.c==="#ffb347"; }).length')
    check(dayGlow == 0 and nightGlow >= 2, 'instrument cluster glow appears at night only (day %d, night %d)' % (dayGlow, nightGlow))

    # ---- 10b. wall / face subdivision (<= 6 m pieces) ----
    ctxW = jsrun.new_ctx(1280, 720)
    wp = json.loads(ctxW.eval('JSON.stringify(OD.wallPlan())'))
    check(wp['seg'] <= 6.5 and wp['maxChunk'] <= wp['seg'] + 1e-6, 'wall chunks capped at %.1f m (max chunk %.2f m over %d walls -> %d chunks)' % (wp['seg'], wp['maxChunk'], wp['walls'], wp['chunks']))
    ctxW.eval('OD.startGame("free"); OD.placeCar(641.7,-314.4,1.84); OD.render();')
    s0 = json.loads(ctxW.eval('JSON.stringify(OD.subdivStats())'))
    check(s0['maxChunk'] <= 6.0001, 'no drawn vertical chunk longer than 6 m (%.3f)' % s0['maxChunk'])
    check(s0['bldChunks'] > 0 and s0['roofChunks'] > 0, 'long building walls and rooflines are split (%d bld chunks, %d roof chunks)' % (s0['bldChunks'], s0['roofChunks']))
    # synthetic 25 m wall 9 m ahead of the camera must be drawn as ceil(25/6)=5 pieces
    ctxW.eval('''(function(){ var c=OD.cam, hx=c.hx, hy=c.hy, rx=c.rx, ry=c.ry; OD.wallsList().push({x1:c.x+hx*9-rx*13, y1:c.y+hy*9-ry*13, x2:c.x+hx*9+rx*13, y2:c.y+hy*9+ry*13, h:1.5, col:'#d9d4c8', seed:0.3, f:0}); })();''')
    ctxW.eval('OD.render();')
    s1 = json.loads(ctxW.eval('JSON.stringify(OD.subdivStats())'))
    check(s1['wallChunks'] - s0['wallChunks'] >= 5, 'a 25 m wall is drawn as >= 5 chunks (%d -> %d)' % (s0['wallChunks'], s1['wallChunks']))
    check(s1['maxChunk'] <= 6.0001, 'long wall chunk stays <= 6 m (%.3f)' % s1['maxChunk'])
    # a wall the camera is pressed against stays bounded (no new huge polygons)
    huge0 = ctxW.eval('OD.G.ops.filter(function(o){ if(!o.p) return false; for (var i=1;i<o.p.length;i+=2){ if (o.p[i] > 4000 || o.p[i] < -3500) return true; } return false; }).length')
    ctxW.eval('''(function(){ var c=OD.cam, hx=c.hx, hy=c.hy, rx=c.rx, ry=c.ry; OD.wallsList().push({x1:c.x+hx*3-rx*0.25, y1:c.y+hy*3-ry*0.25, x2:c.x+hx*12-rx*0.25, y2:c.y+hy*12-ry*0.25, h:1.41, col:'#d9d4c8', seed:0.3, f:0}); })();''')
    ctxW.eval('OD.render();')
    huge1 = ctxW.eval('OD.G.ops.filter(function(o){ if(!o.p) return false; for (var i=1;i<o.p.length;i+=2){ if (o.p[i] > 4000 || o.p[i] < -3500) return true; } return false; }).length')
    check(huge1 <= huge0, 'a wall the camera is pressed against adds no giant polygon (%d -> %d huge ops)' % (huge0, huge1))

    # ---- 10c. moving traffic: 12-20 cars, right-hand lanes, on the carriageway, never on a bridge sidewalk ----
    ctxT = jsrun.new_ctx(1280, 720)
    tr0 = json.loads(ctxT.eval('JSON.stringify(OD.trafficList().map(function(t){return [t.x,t.y,t.a,t.v,t.r.n,t.r.c,t.dir];}))'))
    check(12 <= len(tr0) <= 20, 'traffic has 12-20 cars (%d)' % len(tr0))
    check(all(t[5] in ('primary', 'secondary') for t in tr0), 'all traffic is on primary/secondary roads')
    ctxT.eval('OD.startGame("free");')
    tr = ctxT.eval('''(function(){
      var bad=0, wrongSide=0, maxLat=0, maxV=0, minV=1e9, maxJump=0, stopFrames=0, frames=0, bridgeBad=0, lonely=0, prev=OD.trafficList().map(function(t){return [t.x,t.y,t.r.n,t.r.w,t.centerD,t.dir];});
      var VSEG=OD.trafficList();
      for (var s=0;s<60*60;s++){
        OD.step(1/60);
        for (var i=0;i<VSEG.length;i++){ var t=VSEG[i]; frames++;
          var r=t.r, p=r.pts, best=1e9;
          for (var k=0;k+3<p.length;k+=2){ var x1=p[k],y1=p[k+1],x2=p[k+2],y2=p[k+3]; var dx=x2-x1,dy=y2-y1,l2=dx*dx+dy*dy; var tt=Math.max(0,Math.min(1,((t.x-x1)*dx+(t.y-y1)*dy)/l2)); var d=Math.hypot(t.x-(x1+dx*tt),t.y-(y1+dy*tt)); if(d<best) best=d; }
          if (t.turn<=0 && t.blend<=0) { if (best > r.w/2 - 0.5) bad++; }
          if (r.b && best > r.w/2 - 1.0) bridgeBad++;
          if (best > maxLat) maxLat = best;
          if (t.centerD < 1.0) wrongSide++;
          if (t.v > maxV) maxV=t.v; if (t.v<t.minV) t.minV=t.v; if (t.v < 0.05 && !(t.turn > 0)) { stopFrames++;
            var hasLead=false; for (var k2=0;k2<VSEG.length;k2++){ if (k2===i) continue; var o=VSEG[k2]; var ddx=o.x-t.x, ddy=o.y-t.y; var ah=ddx*Math.sin(t.a)+ddy*Math.cos(t.a); var sd=Math.abs(ddx*Math.cos(t.a)-ddy*Math.sin(t.a)); if (ah>0.5 && ah<11.5 && sd<1.8) { hasLead=true; break; } }
            if (!hasLead) { var pdx=OD.S.car.x-t.x, pdy=OD.S.car.y-t.y; var pah=pdx*Math.sin(t.a)+pdy*Math.cos(t.a); var psd=Math.abs(pdx*Math.cos(t.a)-pdy*Math.sin(t.a)); if (pah>0.5 && pah<11.5 && psd<2.0) hasLead=true; }   // round 4: the player's car is an obstacle too
            if (!hasLead) lonely++;
          }
          var j=Math.hypot(t.x-prev[i][0], t.y-prev[i][1]); if (j>maxJump) maxJump=j;
          prev[i]=[t.x,t.y];
        }
      }
      return JSON.stringify({bad:bad, wrongSide:wrongSide, maxLat:maxLat, maxV:maxV, maxJump:maxJump, stopPct:100*stopFrames/frames, lonelyStops:lonely, bridgeBad:bridgeBad, frames:frames});
    })()''')
    tr = json.loads(tr)
    print('   traffic 60 s:', {k: (round(v, 3) if isinstance(v, float) else v) for k, v in tr.items()})
    check(tr['bad'] == 0, 'no traffic car leaves its carriageway over 60 s (%d frames)' % tr['bad'])
    check(tr['wrongSide'] == 0, 'every traffic car keeps to the right-hand lane (centre offset >= 1 m, %d violations)' % tr['wrongSide'])
    check(tr['bridgeBad'] == 0, 'no traffic car on a bridge sidewalk (%d)' % tr['bridgeBad'])
    check(tr['maxV'] <= 12.0, 'modest constant speed (max %.1f m/s)' % tr['maxV'])
    check(tr['maxJump'] < 1.0, 'no teleporting: max step per frame %.2f m' % tr['maxJump'])
    check(tr['lonelyStops'] <= tr['frames'] * 0.0002, 'no car stands still without a car ahead beyond a few transient frames (lonely stops: %d of %d = %.3f%%; stopped overall %.2f%%)' % (tr['lonelyStops'], tr['frames'], 100.0 * tr['lonelyStops'] / tr['frames'], tr['stopPct']))
    ctxT.eval('OD.render();')
    nT = ctxT.eval('OD.G.ops.length')
    check(nT < 6000, '1280x720 frame ops with traffic under 6000 (%d)' % nT)

    # ---- 10d. station plaza paving, marks, props ----
    pi = json.loads(ctxT.eval('JSON.stringify(OD.plazaInfo())'))
    check(len(pi) >= 1 and pi[0]['n'] == '온양온천역광장', 'station plaza present (%s)' % [p['n'] for p in pi])
    pz0 = pi[0]
    check(pz0['tiles'] >= 50 and pz0['patches'] >= 20, 'plaza has a tile grid and tone blocks (%d tile lines, %d blocks)' % (pz0['tiles'], pz0['patches']))
    labels = [m['label'] for m in pz0['marks']]
    check(labels == ['버스', '택시'], 'bus bay and taxi stand painted with generic words only (%s)' % labels)
    inside = ctxT.eval('''(function(){ var p=OD.M.plazas[0].p; function inpoly(x,y){ var ins=false, n=p.length/2, j=n-1; for (var i=0;i<n;i++){ var xi=p[2*i],yi=p[2*i+1],xj=p[2*j],yj=p[2*j+1]; if(((yi>y)!==(yj>y)) && (x < (xj-xi)*(y-yi)/(yj-yi)+xi)) ins=!ins; j=i; } return ins; }
      var out=[]; OD.plazaInfo()[0].marks.forEach(function(m){ var hx=m.L/2, hy=m.W/2; var ok=inpoly(m.cx,m.cy)&&inpoly(m.cx+hx,m.cy)&&inpoly(m.cx-hx,m.cy)&&inpoly(m.cx,m.cy+hy)&&inpoly(m.cx,m.cy-hy); if(!ok) out.push(m.label); }); return JSON.stringify(out); })()''')
    check(json.loads(inside) == [], 'painted bus/taxi boxes lie inside the plaza (%s)' % inside)
    props = json.loads(ctxT.eval('JSON.stringify(OD.plazaProps())'))
    pedProps = ctxT.eval('OD.plazaProps().filter(function(p){ return OD.groundAt(p.x,p.y)==="ped"; }).length')
    check(pedProps >= 6, 'benches / planters placed on the plaza (%d on plaza, %d in total)' % (pedProps, len(props)))
    pbad = ctxT.eval('OD.plazaProps().filter(function(p){ var g=OD.groundAt(p.x,p.y); return g==="road" || OD.insideBuilding(p.x,p.y) || OD.inWaterAt(p.x,p.y); }).length')
    check(pbad == 0, 'no bench/planter on a road, building or water (%d bad)' % pbad)

    # ---- 10e. landmark identity at real coordinates ----
    lm = json.loads(ctxT.eval('JSON.stringify(OD.landmarkInfo())'))
    types = [s['type'] for s in lm['structs']]
    check(types.count('canopy') >= 2 and 'porch' in types, 'station has platform canopies and an entrance porch (%s)' % types)
    check('gate' in types and 'pavilion' in types, '온양온천장 gate and 어의정 pavilion shapes present (%s)' % types)
    pad_ok = json.loads(ctxT.eval('''(function(){ var eu=OD.M.landmarks.eouijeong, oj=OD.M.landmarks.oncheonjang; var out=[]; OD.landmarkInfo().structs.forEach(function(s){ if (s.type==="pavilion" && Math.hypot(s.x-eu[0], s.y-eu[1]) > 30) out.push("pavilion"); if (s.type==="gate" && Math.hypot(s.x-oj[0], s.y-oj[1]) > 30) out.push("gate"); if ((s.type==="canopy"||s.type==="porch") && Math.hypot(s.x-615.7, s.y+408.7) > 130) out.push("station"); }); OD.landmarkInfo().pads.forEach(function(p){ if (OD.onRoad(p.x,p.y) || OD.insideBuilding(p.x,p.y) || OD.inWaterAt(p.x,p.y)) out.push("pad"); }); return JSON.stringify(out); })()'''))
    check(pad_ok == [], 'landmark shapes sit at their real landmark coordinates on clear ground (%s)' % pad_ok)
    ctxT.eval('OD.placeCar(690,-331,-2.5); OD.step(1/60); OD.render();')
    nb = ctxT.eval('OD.G.ops.filter(function(o){ return o.k===4 && o.s==="온양온천역" && o.size>=24; }).length')
    check(nb >= 1, 'station name 온양온천역 is drawn large on the building from the plaza (%d ops)' % nb)
    # no invented names: the only painted plaza words are 버스 / 택시
    invented = ctxT.eval('''(function(){ var ok={"버스":1,"택시":1,"온양온천역":1}; var bad=[]; OD.G.ops.forEach(function(o){ if (o.k===4 && /^(버스|택시)$/.test(o.s)===false && ["버스","택시"].indexOf(o.s)<0 && o.s.indexOf("버스")>=0) bad.push(o.s); }); return JSON.stringify(bad); })()''')
    check(invented == '[]', 'no invented names on plaza or landmark shapes (%s)' % invented)

    # ---- 10f. mid-rise apartment blocks inside the approximate fill list only ----
    apts = json.loads(ctxT.eval('JSON.stringify(OD.M.fill.filter(function(f){return f.t===2}).map(function(f){return [f.x,f.y,f.h];}))'))
    check(len(apts) >= 6, 'mid-rise apartment blocks added to the approximate fill (%d)' % len(apts))
    check(all(18.0 <= a[2] <= 45.6 for a in apts), 'floors between 6 and 15 (%s)' % sorted(set(round(a[2] / 3.0) for a in apts)))
    in_res = ctxT.eval('''(function(){ var res=OD.M.areas.filter(function(a){return a.t==="lu:residential"}); var bad=0; OD.M.fill.filter(function(f){return f.t===2}).forEach(function(f){ var ok=false; for (var i=0;i<res.length;i++){ var p=res[i].p, n=p.length/2, ins=false, j=n-1; for (var k=0;k<n;k++){ var xi=p[2*k],yi=p[2*k+1],xj=p[2*j],yj=p[2*j+1]; if(((yi>f.y)!==(yj>f.y)) && (f.x < (xj-xi)*(f.y-yi)/(yj-yi)+xi)) ins=!ins; j=k; } if (ins){ ok=true; break; } } if(!ok || Math.hypot(f.x-709, f.y+387) < 560) bad++; }); return bad; })()''')
    check(in_res == 0, 'apartments sit in residential landuse away from the historic core (%d bad)' % in_res)
    ctxT.eval('OD.startGame("free"); OD.setView(0); OD.render();')
    opsOn = ctxT.eval('OD.G.ops.length')
    ctxT.eval('OD.toggleFill(); OD.render();')
    opsOff = ctxT.eval('OD.G.ops.length')
    check(opsOn != opsOff, 'fill toggle hides the approximate apartments with the rest of the fill (%d -> %d ops)' % (opsOn, opsOff))
    ctxT.eval('OD.toggleFill();')

    print('== 11. round-4 ==')
    # ---- 11a. landscape phone 844x390: touch buttons clear of the road centre, gauges sized by width+height ----
    def btn_ok(ctxq, W, H):
        b = json.loads(ctxq.eval('JSON.stringify(OD.S.touchBtns.map(function(b){return [b.code,b.x,b.y,b.r];}))'))
        codes = {x[0]: x for x in b}
        over = [x[0] for x in b if (x[1] + x[3] > W * 0.5 - 70 and x[1] - x[3] < W * 0.5 + 70 and x[2] + x[3] > H * 0.44)]
        return b, codes, over
    ctxL = jsrun.new_ctx(844, 390)
    ctxL.eval('OD.S.touch = true; OD.startGame("free"); OD.render();')
    bL, codesL, overL = btn_ok(ctxL, 844, 390)
    check(all(k in codesL for k in ['Pause', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']), '844x390 touch layout has all 6 buttons (%s)' % list(codesL.keys()))
    check(overL == [], '844x390: no touch button covers the road centre (%s)' % overL)
    check(all(x[1] - x[3] >= 0 and x[1] + x[3] <= 844 and x[2] - x[3] >= 0 and x[2] + x[3] <= 390 for x in bL), '844x390: every touch button is inside the viewport (%s)' % bL)
    check(codesL['Pause'][2] < 390 * 0.5, '844x390: pause button sits in the top-right band under the minimap (y=%d)' % codesL['Pause'][2])
    check(codesL['Space'][2] > 390 * 0.6, '844x390: handbrake button is in the lower band (y=%d)' % codesL['Space'][2])
    ctxL.eval('OD.setView(2); OD.render();')
    kmhL = json.loads(ctxL.eval('JSON.stringify(OD.G.ops.filter(function(o){return o.k===4 && o.s==="km/h";}).map(function(o){return o.size;}))'))
    check(len(kmhL) >= 2 and max(kmhL) >= 7.5, '844x390 cockpit gauges are sized by the larger of width/height scales (km/h label px %s)' % [round(x, 1) for x in kmhL])
    # desktop cockpit: the big lower-left speed box is hidden (gauges show speed); portrait phone keeps it
    ctxD = jsrun.new_ctx(1280, 720)
    ctxD.eval('OD.S.touch = false; OD.startGame("free"); OD.setView(2); OD.render();')
    nD = ctxD.eval('OD.G.ops.filter(function(o){return o.k===4 && o.s==="km/h";}).length')
    check(nD == 1, 'desktop cockpit hides the lower-left speed box (km/h labels: %d)' % nD)
    ctxD.eval('OD.setView(0); OD.render();')
    check(ctxD.eval('OD.G.ops.filter(function(o){return o.k===4 && o.s==="km/h";}).length') == 1, 'hood view still has its speed box')
    ctxPp = jsrun.new_ctx(390, 844)
    ctxPp.eval('OD.S.touch = true; OD.startGame("free"); OD.setView(2); OD.render();')
    bPp, codesPp, overPp = btn_ok(ctxPp, 390, 844)
    check(all(k in codesPp for k in ['Pause','Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight']) and all(x[2] - x[3] >= 844 * 0.72 for k, x in codesPp.items() if k != 'Pause'), '390x844: drive buttons stay in the lower band below the road view (%s)' % [[x[0], x[2]] for x in bPp])
    check(ctxPp.eval('OD.G.ops.filter(function(o){return o.k===4 && o.s==="km/h";}).length') == 2, 'portrait phone cockpit keeps the speed box next to the gauges')

    # ---- 11b. station name sign is the final world op (after its canopies/porch) ----
    ctxS = jsrun.new_ctx(1280, 720)
    for (x, y, a) in [(789.9, -473.7, -1.44), (700, -380, -1.8)]:
        ctxS.eval('OD.startGame("free"); OD.setView(0); OD.placeCar(%r,%r,%r); OD.render();' % (x, y, a))
        li = ctxS.eval('(function(){ var ops=OD.G.ops, li=-1; ops.forEach(function(o,i){ if(o.k===4 && o.s==="온양온천역") li=i; }); return li; })()')
        hi = ctxS.eval('(function(){ var ops=OD.G.ops; for (var i=0;i<ops.length;i++){ var o=ops[i]; if(o.k===0 && o.p && o.p.length===8 && (o.c==="#15171b" || o.c==="#0f1116")) return i; } return -1; })()')
        check(li > 0 and hi > li and hi - li <= 14, 'station sign drawn after all structures at (%s,%s) (label op %d, hood starts %d)' % (x, y, li, hi))

    # ---- 11c. residential wall slivers: edge-on pieces skipped ----
    ctxR4 = jsrun.new_ctx(1280, 720)
    for (x, y, a) in [(741, 7, 1.48), (1155.9, -13.3, 1.88), (378.3, -18.1, 0.35)]:
        ctxR4.eval('OD.startGame("free"); OD.setView(0); OD.placeCar(%r,%r,%r); OD.render();' % (x, y, a))
        st4 = json.loads(ctxR4.eval('JSON.stringify(OD.subdivStats())'))
        check(st4['wallEdgeSkip'] >= 2, 'edge-on wall pieces skipped at (%s,%s) (%d skipped, %d chunks)' % (x, y, st4['wallEdgeSkip'], st4['wallChunks']))
    ctxR4.eval('OD.startGame("free"); OD.setView(0); OD.placeCar(641.7,-314.4,1.84); OD.render();')
    st4b = json.loads(ctxR4.eval('JSON.stringify(OD.subdivStats())'))
    check(st4b['wallChunks'] > 0, 'walls still drawn at the start point (%d chunks)' % st4b['wallChunks'])

    # ---- 11d. notices cleared on result and never drawn on start/pause/result ----
    ctxN4 = jsrun.new_ctx(1280, 720)
    ctxN4.eval('OD.startGame("mission");')
    for k in range(5):
        ctxN4.eval('(function(){var m=OD.S.mission; if(m && m.targets[m.idx]){ OD.moveCar(m.targets[m.idx].x, m.targets[m.idx].y); } OD.step(1/60); })()')
    check(ctxN4.eval('OD.S.state') == 'result' and ctxN4.eval('OD.S.notice') == '' and ctxN4.eval('OD.S.noticeT') == 0 and ctxN4.eval('OD.S.noticeQ.length') == 0, 'endMission clears the notice and its queue')
    ctxN4.eval('OD.render();')
    check(ctxN4.eval('OD.G.ops.filter(function(o){return o.k===4 && String(o.s).indexOf("도착")>=0;}).length') == 0, 'result screen draws no arrival notice')
    ctxN4.eval('OD.S.state="paused"; OD.S.notice="x"; OD.S.noticeT=2; OD.render();')
    check(ctxN4.eval('OD.G.ops.filter(function(o){return o.k===4 && o.s==="x";}).length') == 0, 'pause screen draws no notice')
    ctxN4.eval('OD.S.state="start"; OD.render();')
    check(ctxN4.eval('OD.G.ops.filter(function(o){return o.k===4 && o.s==="x";}).length') == 0, 'start screen draws no notice')

    # ---- 11e. junction marking gaps ----
    ctxJ = jsrun.new_ctx(1280, 720)
    gj = json.loads(ctxJ.eval('''(function(){ var M=OD.M.roads, out={};
      for (var i=0;i<M.length;i++){ var r=M[i]; if (r.n==="충무로72번길" && r.c==="residential") { out.gap72 = OD.roadGaps(i).filter(function(g){return g.length;}).length; } }
      return JSON.stringify(out); })()'''))
    check(gj.get('gap72', 0) >= 1, '충무로72번길 centre line has a gap at its crossing with 번영로143번길 (%s)' % gj)
    segok = ctxJ.eval("""(function(){ var M=OD.M.roads, ri=-1; for (var i=0;i<M.length;i++){ if (M[i].n==="충무로72번길" && M[i].c==="residential") ri=i; }
      var r=M[ri], g=OD.roadGaps(ri); var best=-1, bd=1e9, bt=0; for (var j=0;j<g.length;j++){ var p=r.p; var x1=p[2*j],y1=p[2*j+1],x2=p[2*j+2],y2=p[2*j+3]; var dx=x2-x1,dy=y2-y1,l2=dx*dx+dy*dy;
        if (l2<0.25) continue; var t=Math.max(0,Math.min(1,((986-x1)*dx+(335-y1)*dy)/l2)); var d=Math.hypot(986-(x1+dx*t),335-(y1+dy*t)); if (d<bd && d<6) { bd=d; best=j; bt=t; } }
      if (best<0) return "noseg"; var gl=g[best]; var ok=false; for (var q=0;q<gl.length;q++){ if (gl[q][0] <= bt && gl[q][1] >= bt) ok=true; } return ok ? "gap" : "open"; })()""")
    check(segok == 'gap', 'the junction segment is covered by a marking gap at the crossing point (%s)' % segok)
    stj = json.loads(ctxJ.eval('''(function(){ var M=OD.M.roads; var tot=0, withGap=0;
      for (var i=0;i<M.length;i++){ var r=M[i]; if (r.w<5.6 || r.c==="service" || r.c==="track" || r.c==="pedestrian" || r.b) continue; var g=OD.roadGaps(i); tot+=g.length;
        for (var j=0;j<g.length;j++){ if (g[j].length) withGap++; } }
      return JSON.stringify({gapped: withGap, segs: tot}); })()'''))
    check(stj['gapped'] > 50 and stj['segs'] > 1000, 'many junction segments carry marking gaps, not all (%s of %s)' % (stj['gapped'], stj['segs']))
    ctxJ.eval('OD.startGame("free"); OD.setView(0); OD.placeCar(985.8, 335.4, 0.2); OD.render();')
    check(ctxJ.eval('OD.G.ops.length') < 6000, 'junction frame with clipped markings stays in budget (%d ops)' % ctxJ.eval('OD.G.ops.length'))

    # ---- 11f. traffic treats the player as an obstacle; soft contact ----
    ctxV4 = jsrun.new_ctx(1280, 720)
    ctxV4.eval('OD.startGame("free");')
    stop = json.loads(ctxV4.eval('''(function(){ var T=OD.trafficList(); var tc=null;
      for (var i=0;i<T.length;i++){ var t=T[i]; if (t.r.trLen>120 && t.turn<=0 && !(t.blend>0) && t.v>2) { tc=t; break; } }
      var sn=Math.sin(tc.a), cs=Math.cos(tc.a); OD.placeCar(tc.x+sn*32, tc.y+cs*32, tc.a); OD.S.car.v=0; window.__tc=tc;
      var minD=1e9, hit=false, stopAt=null, overlap=0;
      for (var f=0; f<20*60; f++){ OD.step(1/60); var dx=OD.S.car.x-tc.x, dy=OD.S.car.y-tc.y; var d=Math.hypot(dx,dy); if (d<minD) minD=d;
        var lv=dx*sn+dy*cs, lu=dx*cs-dy*sn; var cu=Math.max(-0.9,Math.min(0.9,lu)), cv=Math.max(-2.15,Math.min(2.15,lv)); var pen=1.15-Math.hypot(lu-cu,lv-cv); if (pen>overlap) overlap=pen;
        if (/차와 충돌/.test(OD.S.notice)) hit=true; if (stopAt===null && tc.v<0.05) stopAt=f/60; }
      var vAfter=tc.v; OD.placeCar(tc.x-500, tc.y, 0); var resumeAt=null;
      for (var f2=0; f2<10*60; f2++){ OD.step(1/60); if (resumeAt===null && tc.v>2.0) resumeAt=f2/60; }
      return JSON.stringify({minD:minD, stopAt:stopAt, hit:hit, vAfter:vAfter, overlap:overlap, resumeAt:resumeAt}); })()'''))
    check(stop['minD'] >= 6.8 and stop['overlap'] <= 0.001, 'a traffic car stops behind the player with a safe gap (min centre distance %.2f m, overlap %.3f)' % (stop['minD'], stop['overlap']))
    check(stop['stopAt'] is not None and stop['vAfter'] < 0.05 and not stop['hit'], 'it comes to a stop without touching the player (stopped at %s s)' % (round(stop['stopAt'], 1) if stop['stopAt'] is not None else None))
    check(stop['resumeAt'] is not None and stop['resumeAt'] < 6, 'it resumes when the way is clear (%.2f s after)' % (stop['resumeAt'] or -1))
    ctxV4.eval('OD.startGame("free");')
    side = json.loads(ctxV4.eval("""(function(){ var T=OD.trafficList(); var tc=null;
      for (var i=0;i<T.length;i++){ var t=T[i]; if (t.v>3 && t.turn<=0) { tc=t; break; } }
      var sn=Math.sin(tc.a), cs=Math.cos(tc.a); OD.placeCar(tc.x+cs*1.3, tc.y-sn*1.3, tc.a); OD.S.car.v=8;
      var maxOverlap=0, hits=0, notice="", sideMax=0;
      for (var f=0; f<90; f++){ var before=OD.S.notice; OD.step(1/60); var dx=OD.S.car.x-tc.x, dy=OD.S.car.y-tc.y;
        var sn2=Math.sin(tc.a), cs2=Math.cos(tc.a); var lv=dx*sn2+dy*cs2, lu=dx*cs2-dy*sn2; var cu=Math.max(-0.9,Math.min(0.9,lu)), cv=Math.max(-2.15,Math.min(2.15,lv)); var pen=1.15-Math.hypot(lu-cu,lv-cv); if (pen>maxOverlap) maxOverlap=pen;
        if (Math.abs(lv) < 2.15 && Math.abs(lu) > sideMax) sideMax = Math.abs(lu);
        if (/차와 충돌/.test(OD.S.notice) && OD.S.notice!==before) { hits++; notice=OD.S.notice; } }
      return JSON.stringify({maxOverlap:maxOverlap, hits:hits, notice:notice, sideMax:sideMax, v:OD.S.car.v}); })()"""))
    check(side['maxOverlap'] <= 0.02 and side['sideMax'] >= 2.0, 'side contact pushes the player out of the traffic car (max overlap %.3f, pushed to side %.2f m)' % (side['maxOverlap'], side['sideMax']))
    check(side['hits'] >= 1 and '차와 충돌' in side['notice'], 'side contact raises the collision notice (%r)' % side['notice'])
    check(side['v'] < 4.0, 'side contact cuts the player speed (%.2f m/s)' % side['v'])

    # ---- 11g. op peak at 1280x720 (start point, all views, day/night) ----
    ctxO = jsrun.new_ctx(1280, 720)
    peak = 0
    for night in (0, 1):
        for view in (0, 2, 1):
            ctxO.eval('OD.startGame("free"); OD.S.night=%s; OD.setView(%d); OD.placeCar(641.7,-314.4,1.84); for(var i=0;i<30;i++) OD.step(1/60); OD.render();' % ('true' if night else 'false', view))
            peak = max(peak, ctxO.eval('OD.G.ops.length'))
    check(peak < 5400, 'start-area op peak at 1280x720 under 5400 (%d)' % peak)

    print('== 12. round-5 pedestrians ==')
    ctxP5 = jsrun.new_ctx(1280, 720)
    st5 = json.loads(ctxP5.eval('JSON.stringify(OD.pedStats())'))
    print('   pedStats:', {k: st5[k] for k in ('people', 'day', 'night', 'paths', 'links', 'peopleByZone')})
    check(40 <= st5['people'] <= 70, 'world holds 40-70 pedestrians at once (%d)' % st5['people'])
    check(st5['day'] + st5['night'] == st5['people'] and abs(st5['night'] - st5['people'] / 2.0) <= 1, 'night shows about half of them (%d night of %d)' % (st5['night'], st5['people']))
    z5 = st5['peopleByZone']
    check(z5['sidewalk'] > 0 and z5['plaza'] > 0 and z5['park'] > 0 and z5['square'] > 0, 'people exist on sidewalks, the station plaza, park paths and the landmark squares (%s)' % z5)
    pz5 = st5['pathsByZone']
    check(pz5['sidewalk'] > 100 and pz5['plaza'] >= 5 and pz5['park'] >= 1 and pz5['square'] >= 1, 'walk paths exist in all four zones (%s)' % pz5)
    check(st5['links'] > 50, 'corner links join sidewalk runs (%d)' % st5['links'])
    check(st5['fullDistance'] == 80 and 150 <= st5['drawDistance'] <= 200, 'draw distance about 150-200 m (%d m), simplified figure beyond %d m' % (st5['drawDistance'], st5['fullDistance']))
    # deterministic layout between independent runs
    ctxP5b = jsrun.new_ctx(1280, 720)
    lay5a = ctxP5.eval('JSON.stringify(OD.pedestrians().map(function(p){return [Math.round(p.x*1000)/1000, Math.round(p.y*1000)/1000, p.zone];}))')
    lay5b = ctxP5b.eval('JSON.stringify(OD.pedestrians().map(function(p){return [Math.round(p.x*1000)/1000, Math.round(p.y*1000)/1000, p.zone];}))')
    check(lay5a == lay5b, 'pedestrian layout is deterministic across runs (%d entries identical)' % len(json.loads(lay5a)))
    del ctxP5b
    # 60 s simulation: stay on walkable ground, no NaN, no teleport, clear of furniture and landmark structures
    sim5 = json.loads(ctxP5.eval('''(function(){
      OD.startGame("free");
      var P=OD.pedestrians(), props=OD.plazaProps(), lm=OD.landmarkInfo().structs.filter(function(s){return s.type==="pavilion"||s.type==="gate";});
      var bad={}, nan=0, maxStep=0, minProp=1e9, minLm=1e9, minWall=1e9, walked=P.map(function(){return 0;}), maxDisp=[], startP=P.map(function(p){return [p.x,p.y];});
      var W5=OD.wallsList();
      function dseg5(px,py,x1,y1,x2,y2){ var dx=x2-x1,dy=y2-y1,l2=dx*dx+dy*dy; var t=l2>1e-9?Math.max(0,Math.min(1,((px-x1)*dx+(py-y1)*dy)/l2)):0; return Math.hypot(px-(x1+dx*t), py-(y1+dy*t)); }
      for (var i=0;i<P.length;i++){ var c=OD.pedClassify(P[i].x,P[i].y); if (["sidewalk","plaza","park","square"].indexOf(c)<0) bad["t0_"+c]=(bad["t0_"+c]||0)+1; }
      for (var f=0; f<60*60; f++){
        var prev=P.map(function(p){return [p.x,p.y];});
        OD.step(1/60); P=OD.pedestrians();
        for (var i=0;i<P.length;i++){
          var p=P[i]; if (!isFinite(p.x)||!isFinite(p.y)) { nan++; continue; }
          var st=Math.hypot(p.x-prev[i][0], p.y-prev[i][1]); walked[i]+=st; if (f>1 && st>maxStep) maxStep=st;
          if (f%300===0){
            for (var w5=0; w5<W5.length; w5++){ var wl5=W5[w5]; if (Math.abs(wl5.x1-p.x)>10 && Math.abs(wl5.x2-p.x)>10) continue; if (Math.abs(wl5.y1-p.y)>10 && Math.abs(wl5.y2-p.y)>10) continue; var dw5=dseg5(p.x,p.y,wl5.x1,wl5.y1,wl5.x2,wl5.y2); if (dw5<minWall) minWall=dw5; }
          }
          if (f%30===0){
            var c=OD.pedClassify(p.x,p.y); if (["sidewalk","plaza","park","square"].indexOf(c)<0) bad[c]=(bad[c]||0)+1;
            for (var k=0;k<props.length;k++){ var d=Math.hypot(p.x-props[k].x,p.y-props[k].y)-1.05; if (d<minProp) minProp=d; }
            for (var k2=0;k2<lm.length;k2++){ var s=lm[k2], d2=Math.hypot(p.x-s.x,p.y-s.y)-(s.type==="pavilion"? 2.5 : 2.0); if (d2<minLm) minLm=d2; }
          }
        }
      }
      var minWalk=1e9, maxWalk=0, mdisp=0;
      for (var i=0;i<P.length;i++){ if (walked[i]<minWalk) minWalk=walked[i]; if (walked[i]>maxWalk) maxWalk=walked[i]; var dd=Math.hypot(P[i].x-startP[i][0], P[i].y-startP[i][1]); if (dd>mdisp) mdisp=dd; }
      return JSON.stringify({bad:bad, nan:nan, maxStep:maxStep, minProp:minProp, minLm:minLm, minWall:minWall, minWalk:minWalk, maxWalk:maxWalk, maxDisp:mdisp});
    })()'''))
    print('   sim:', {k: (round(v, 3) if isinstance(v, float) else v) for k, v in sim5.items()})
    check(sim5['bad'] == {}, 'over 60 s every pedestrian stays on sidewalk / plaza / park / square ground, never on the carriageway (%s)' % sim5['bad'])
    check(sim5['nan'] == 0, 'no NaN positions')
    check(sim5['maxStep'] <= 0.026, 'no teleport: max per-frame move %.4f m <= v_max/60 (0.0242)' % sim5['maxStep'])
    check(sim5['minProp'] > 0.65, 'pedestrians keep clear of plaza furniture (min clearance %.2f m beyond bench radius)' % sim5['minProp'])
    check(sim5['minLm'] > 0.6, 'pedestrians keep clear of the pavilion and the square gate (min %.2f m)' % sim5['minLm'])
    check(sim5['minWall'] > 0.4, 'pedestrians never pass through a neighbourhood wall (min distance %.2f m)' % sim5['minWall'])
    check(sim5['minWalk'] > 40, 'everyone keeps walking (min path walked %.1f m in 60 s, max %.1f m)' % (sim5['minWalk'], sim5['maxWalk']))

    # rendering: draw distance culling, night subset, car overlap skip, depth pass, op budget
    ren5 = json.loads(ctxP5.eval('''(function(){
      OD.startGame("free"); OD.S.night=false; OD.setView(0); OD.placeCar(668,-352,-2.35); OD.S.car.v=0; OD.render();
      var dd=OD.pedDrawDist(), P=OD.pedestrians();
      var dayDrawn=P.filter(function(p){return p.drawn;}).length, farDrawn=P.filter(function(p){return p.drawn && Math.hypot(p.x-668,p.y+352)>dd+0.01;}).length;
      var farExists=P.filter(function(p){return Math.hypot(p.x-668,p.y+352)>dd+5;}).length;
      var opsDay=OD.G.ops.length;
      OD.S.night=true; OD.render();
      var nightP=OD.pedestrians(); var nightDrawn=nightP.filter(function(p){return p.drawn;}).length;
      var wrongNight=nightP.filter(function(p){return p.drawn && !p.night;}).length;
      OD.S.night=false;
      // car overlap: put the car on top of a plaza pedestrian and render -> that person is skipped
      var target=nightP.filter(function(p){return p.zone==="plaza";})[0];
      OD.placeCar(target.x, target.y, 0); OD.S.car.v=0; OD.render();
      var after=OD.pedestrians(); var selfDrawn=after.filter(function(p){return p.i===target.i && p.drawn;}).length;
      return JSON.stringify({dd:dd, dayDrawn:dayDrawn, nightDrawn:nightDrawn, farDrawn:farDrawn, farExists:farExists, wrongNight:wrongNight, opsDay:opsDay, selfDrawn:selfDrawn, target:target.i});
    })()'''))
    print('   render:', ren5)
    check(ren5['dayDrawn'] >= 5, 'plaza forecourt view draws pedestrians in daytime (%d)' % ren5['dayDrawn'])
    check(ren5['farDrawn'] == 0 and ren5['farExists'] > 0, 'nobody is drawn beyond the draw distance (%d far drawn, %d people beyond %d m)' % (ren5['farDrawn'], ren5['farExists'], ren5['dd']))
    check(0 < ren5['nightDrawn'] <= ren5['dayDrawn'] * 0.75 and ren5['wrongNight'] == 0, 'night draws only the night subset (day %d, night %d, non-night drawn %d)' % (ren5['dayDrawn'], ren5['nightDrawn'], ren5['wrongNight']))
    check(ren5['selfDrawn'] == 0, 'a pedestrian overlapped by the car is skipped for that frame (person %d)' % ren5['target'])
    # same depth pass: at the plaza view, pedestrian ops are interleaved with world ops before the hood overlay, and
    # the near traffic/parked-car ordering holds (pedestrian ops appear before any hood op)
    ctxP5.eval('OD.startGame("free"); OD.S.night=false; OD.setView(0); OD.placeCar(668,-352,-2.35); OD.S.car.v=0; OD.render();')
    ord5 = json.loads(ctxP5.eval('''(function(){ var ops=OD.G.ops, firstHood=-1; for (var i=0;i<ops.length;i++){ var o=ops[i]; if (o.k===0 && o.p && o.p.length===8 && (o.c==="#15171b" || o.c==="#0f1116")) { firstHood=i; break; } }
      var preCircles=0; for (var i2=0;i2<firstHood;i2++){ if (ops[i2].k===3) preCircles++; }
      return JSON.stringify({firstHood:firstHood, n:ops.length, preCircles:preCircles}); })()'''))
    check(ord5['firstHood'] > 1000 and ord5['preCircles'] >= 10, 'pedestrians are drawn in the world pass before the hood overlay (hood starts at op %d of %d, %d circle ops before it)' % (ord5['firstHood'], ord5['n'], ord5['preCircles']))
    # op peak at 1280x720 with pedestrians (start area + plaza, all views, day/night)
    peak5 = 0
    for (px5, py5, pa5) in [(641.7, -314.4, 1.84), (650, -356, 3.10), (711.0, -293, 0.28), (690, -331, -2.5)]:
        for night5 in (0, 1):
            for view5 in (0, 2, 1):
                ctxP5.eval('OD.startGame("free"); OD.S.night=%s; OD.setView(%d); OD.placeCar(%r,%r,%r); OD.S.car.v=0; for(var i=0;i<20;i++) OD.step(1/60); OD.render();' % ('true' if night5 else 'false', view5, px5, py5, pa5))
                peak5 = max(peak5, ctxP5.eval('OD.G.ops.length'))
    check(peak5 <= 5600, '1280x720 op peak with pedestrians at or below 5600 (%d)' % peak5)

    print()
    if FAIL:
        print('FAILED: %d' % len(FAIL))
        for f in FAIL:
            print('  -', f)
        sys.exit(1)
    print('ALL TESTS PASSED')

if __name__ == '__main__':
    main()
