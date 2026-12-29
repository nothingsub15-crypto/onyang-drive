#!/usr/bin/env python3
"""Dump scene-child triangle counts of the built HTML (dev aid for the Round 9 budget)."""
import asyncio, json, os, sys, time
EXE = "/workspace/candy-tools/chrome-headless-shell-linux64/chrome-headless-shell"
LIBS = "/workspace/candy-tools/debs-root/usr/lib/x86_64-linux-gnu:/workspace/candy-tools/debs-root/lib/x86_64-linux-gnu"
os.environ["LD_LIBRARY_PATH"] = LIBS + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")
ARGS = ["--allow-file-access-from-files", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl", "--disable-gpu-sandbox"]
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


async def main():
    from playwright.async_api import async_playwright
    fname = sys.argv[1] if len(sys.argv) > 1 else "onyang-drive-3d.html"
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=EXE, args=ARGS)
        ctx = await b.new_context(viewport={"width": 1280, "height": 720})
        pg = await ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)[:300]))
        t0 = time.time()
        await pg.goto("file://" + os.path.join(ROOT, fname))
        await pg.wait_for_function("window.OD && OD.RND && OD.RND.frameNo >= 2", timeout=40000)
        print('load %.2fs' % (time.time() - t0), 'errs', errs[:4])
        out = await pg.evaluate('''(function(){
          var res=[]; var sc=OD.R3.scene;
          var idx=0;
          sc.children.forEach(function(o){
            var tris=0, verts=0, n=0;
            o.traverse(function(c){ if(c.isMesh){ var g=c.geometry; var t=g.index? g.index.count/3 : (g.attributes.position? g.attributes.position.count/3:0); var inst = c.isInstancedMesh? c.count : 1; tris += t*inst; verts += (g.attributes.position? g.attributes.position.count:0)*inst; n++; } });
            var mat=''; if(o.material){ mat = (o.material.type||''); if (o.material.map && o.material.map.image && o.material.map.image.width) mat += ' map' + o.material.map.image.width; }
            res.push({i:idx++, type:o.type, tris:Math.round(tris), verts:Math.round(verts), meshes:n, inst:(o.isInstancedMesh?o.count:0), mat:mat});
          });
          return {n:res.length, res:res, stats:OD.stats(), counts:OD.counts()};
        })()''')
        print('scene children', out['n'], 'stats', out['stats'])
        print('counts', json.dumps(out['counts'], ensure_ascii=False))
        tot = 0
        for r in out['res']:
            tot += r['tris']
            if r['tris'] > 0:
                print('%3d %-12s tris %8d verts %8d meshes %3d inst %4d %s' % (r['i'], r['type'], r['tris'], r['verts'], r['meshes'], r['inst'], r['mat']))
        print('total tris in scene children', tot)
        print('--- top 24 ---')
        for r in sorted(out['res'], key=lambda q: -q['tris'])[:24]:
            print('%3d %-8s tris %8d meshes %3d inst %4d %s' % (r['i'], r['type'], r['tris'], r['meshes'], r['inst'], r['mat']))
        await b.close()

asyncio.run(main())
