import asyncio, os, json
EXE = "/workspace/candy-tools/chrome-headless-shell-linux64/chrome-headless-shell"
LIBS = "/workspace/candy-tools/debs-root/usr/lib/x86_64-linux-gnu:/workspace/candy-tools/debs-root/lib/x86_64-linux-gnu"
os.environ["LD_LIBRARY_PATH"] = LIBS + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")
ARGS = ["--allow-file-access-from-files", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl", "--disable-gpu-sandbox"]
JS = r'''(function(){
  var want = [14,15,16,17,18,19,20,22,23,54,55,57,58,60,62,69,71,73,92,65,97,93,130];
  var sc=OD.R3.scene, res=[];
  sc.children.forEach(function(o, idx){
    if(!o.isMesh || want.indexOf(idx)<0) return;
    var g=o.geometry; if(!g.boundingBox) g.computeBoundingBox();
    var bb=g.boundingBox; var t=g.index? g.index.count/3 : g.attributes.position.count/3;
    var colA=g.attributes.color; var avg='';
    if(colA){ var r=0,gg=0,bb2=0,n=colA.count,m=Math.max(1,Math.floor(n/400)); for(var q=0;q<n;q+=m){r+=colA.getX(q);gg+=colA.getY(q);bb2+=colA.getZ(q);} var cnt=Math.ceil(n/m); avg=Math.round(r/cnt*255)+','+Math.round(gg/cnt*255)+','+Math.round(bb2/cnt*255); }
    res.push({i:idx, tris:Math.round(t), avg:avg, bb:[Math.round(bb.min.y*10)/10,Math.round(bb.max.y*10)/10], mat:o.material.type, map: o.material.map? (o.material.map.image? o.material.map.image.width:0):0, side:o.material.side});
  });
  return res;
})()'''

async def main():
    from playwright.async_api import async_playwright
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=EXE, args=ARGS)
        ctx = await b.new_context(viewport={"width": 1280, "height": 720})
        pg = await ctx.new_page()
        await pg.goto("file:///workspace/onyang-drive-3d/onyang-drive-3d.html")
        await pg.wait_for_function("window.OD && OD.RND && OD.RND.frameNo >= 2", timeout=60000)
        out = await pg.evaluate(JS)
        for r in out:
            print(r)
        await b.close()

asyncio.run(main())
