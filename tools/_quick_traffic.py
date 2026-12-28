import json, sys, math
sys.path.insert(0, '/workspace/onyang-drive/tools')
import jsrun

# A. car stops behind the player and resumes
c = jsrun.new_ctx(1280, 720)
c.eval("OD.startGame('free');")
r = c.eval("""(function(){
  // pick a traffic car on a long straight stretch; put the player 32 m ahead in its lane
  var T=OD.trafficList(); var tc=null;
  for (var i=0;i<T.length;i++){ var t=T[i]; if (t.r.trLen>120 && t.turn<=0 && !(t.blend>0) && t.v>2) { tc=t; break; } }
  var sn=Math.sin(tc.a), cs=Math.cos(tc.a);
  OD.placeCar(tc.x+sn*32, tc.y+cs*32, tc.a); OD.S.car.v=0;
  window.__tc=tc;
  var minD=1e9, hit=false, stopAt=null, frames=0;
  for (var f=0; f<20*60; f++){ OD.step(1/60); frames++;
    var dx=OD.S.car.x-tc.x, dy=OD.S.car.y-tc.y; var d=Math.hypot(dx,dy);
    if (d<minD) minD=d;
    if (/차와 충돌/.test(OD.S.notice)) hit=true;
    if (stopAt===null && tc.v<0.05) stopAt=f/60;
  }
  var vAfter=tc.v, dEnd=Math.hypot(OD.S.car.x-tc.x, OD.S.car.y-tc.y);
  // now move the player off the road and let the car resume
  OD.placeCar(tc.x-500, tc.y, 0);
  var resumeAt=null;
  for (var f2=0; f2<10*60; f2++){ OD.step(1/60); if (resumeAt===null && tc.v>2.0) resumeAt=f2/60; }
  return JSON.stringify({i:tc.i, road:tc.r.n, minD:+minD.toFixed(2), dEnd:+dEnd.toFixed(2), stopAt:stopAt, hit:hit, vAfter:+vAfter.toFixed(2), resumeAt:resumeAt, vResumed:+tc.v.toFixed(2)});
})()""")
print('A stop-behind:', r)

# B. side contact push-out
c = jsrun.new_ctx(1280, 720)
c.eval("OD.startGame('free');")
r = c.eval("""(function(){
  var T=OD.trafficList(); var tc=null;
  for (var i=0;i<T.length;i++){ var t=T[i]; if (t.v>3 && t.turn<=0) { tc=t; break; } }
  var sn=Math.sin(tc.a), cs=Math.cos(tc.a);
  // place the player beside the car, 1.3 m to its right, same along-track position, driving forward at 8 m/s
  OD.placeCar(tc.x + cs*1.3, tc.y - sn*1.3, tc.a); OD.S.car.v=8;
  window.__tc=tc;
  var maxOverlap=0, hits=0, lastNotice='';
  for (var f=0; f<90; f++){
    var before=OD.S.notice;
    OD.step(1/60);
    var dx=OD.S.car.x-tc.x, dy=OD.S.car.y-tc.y;
    var lv=dx*sn+dy*cs, lu=dx*cs-dy*sn;
    var cu=Math.max(-0.9,Math.min(0.9,lu)), cv=Math.max(-2.15,Math.min(2.15,lv));
    var pen=1.15-Math.hypot(lu-cu, lv-cv);
    if (pen>maxOverlap) maxOverlap=pen;
    if (/차와 충돌/.test(OD.S.notice) && OD.S.notice!==before) { hits++; lastNotice=OD.S.notice; }
  }
  var dx=OD.S.car.x-tc.x, dy=OD.S.car.y-tc.y;
  return JSON.stringify({maxOverlap:+maxOverlap.toFixed(3), hits:hits, lastNotice:lastNotice, sideAfter:+(dx*cs-dy*sn).toFixed(2), v:+OD.S.car.v.toFixed(2)});
})()""")
print('B side contact:', r)

# C. player drives head-on into a traffic car
c = jsrun.new_ctx(1280, 720)
c.eval("OD.startGame('free');")
r = c.eval("""(function(){
  var T=OD.trafficList(); var tc=null;
  for (var i=0;i<T.length;i++){ var t=T[i]; if (t.v>3 && t.turn<=0 && t.r.trLen>100) { tc=t; break; } }
  var sn=Math.sin(tc.a), cs=Math.cos(tc.a);
  OD.placeCar(tc.x+sn*24, tc.y+cs*24, tc.a+Math.PI); OD.S.car.v=0; OD.setKey('ArrowUp', true);
  var minGap=1e9, overlap=0, hit=false;
  for (var f=0; f<8*60; f++){
    OD.step(1/60);
    var dx=OD.S.car.x-tc.x, dy=OD.S.car.y-tc.y;
    var lv=dx*sn+dy*cs, lu=dx*cs-dy*sn;
    var cu=Math.max(-0.9,Math.min(0.9,lu)), cv=Math.max(-2.15,Math.min(2.15,lv));
    var pen=1.15-Math.hypot(lu-cu, lv-cv); if (pen>overlap) overlap=pen;
    var d=Math.hypot(dx,dy); if (d<minGap) minGap=d;
    if (/차와 충돌/.test(OD.S.notice)) hit=true;
  }
  return JSON.stringify({minGap:+minGap.toFixed(2), maxOverlap:+overlap.toFixed(3), hit:hit, v:+OD.S.car.v.toFixed(2), tv:+tc.v.toFixed(2)});
})()""")
print('C head-on:', r)
