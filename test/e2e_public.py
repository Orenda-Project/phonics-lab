"""Public build check against the real URL. Usage: python3 test/e2e_public.py [URL]. Needs test/fixtures (make_fixtures.py). Screenshots in test/out-public/."""
import sys, os, numpy as np, soundfile as sf
from playwright.sync_api import sync_playwright
here = os.path.dirname(os.path.abspath(__file__)); out = f"{here}/out-public"; os.makedirs(out, exist_ok=True)
url = sys.argv[1] if len(sys.argv) > 1 else "https://orenda-project.github.io/tinkering-rnd/phonics-lab/"
y, sr = sf.read(f"{here}/fixtures/clip0_short-a_plain.wav", dtype="float32"); sf.write(f"{out}/fakemic.wav", np.concatenate([np.zeros(6400, np.float32), y, np.zeros(16000, np.float32)]), 16000)
fails = []; ok = lambda c, m: (print(("PASS " if c else "FAIL ") + m), None if c else fails.append(m))
with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", f"--use-file-for-fake-audio-capture={out}/fakemic.wav", "--autoplay-policy=no-user-gesture-required"])
    ctx = b.new_context(viewport={"width": 1280, "height": 900}, permissions=["microphone"]); pg = ctx.new_page(); errs = []; bad = []
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None); pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("response", lambda r: bad.append((r.status, r.url)) if r.status >= 400 else None)
    pg.goto(url); pg.wait_for_selector(".row"); pg.wait_for_function("document.querySelectorAll('.row').length==47"); pg.wait_for_timeout(1500)
    ok(pg.locator("[data-act=gen]").count() == 47, "Generate buttons present"); ok("non-commercial" in pg.inner_text(".foot"), "licence note in footer")
    pg.screenshot(path=f"{out}/sounds-desktop.png")
    pg.click(".row[data-sid=cons-s] [data-act=gen]"); pg.wait_for_function("document.querySelector('.row[data-sid=cons-s] .out').textContent.includes('Generated in')", timeout=420000); print(pg.inner_text(".row[data-sid=cons-s] .out")[:120])
    r = pg.evaluate("""async()=>{const L=window.__lab,o=[];for(const d of L.defs.slice(0,6).concat(L.defs.slice(-3))){const y=await L.speaker.generate(d);const ref=L.parseWav(await (await fetch('./models/speaker/takes/'+d.sid+'.wav')).arrayBuffer()).samples;let md=0;const n=Math.min(y.length,ref.length);for(let i=0;i<n;i++)md=Math.max(md,Math.abs(y[i]-ref[i]));o.push([d.sid,y.length,ref.length,md]);}return o}""")
    print(r[:3]); ok(all(a[1] == a[2] and a[3] < 0.005 for a in r), f"{len(r)} generated sounds match stored takes")
    row = pg.locator(".row[data-sid=short-a]"); row.locator("[data-act=say]").click(); pg.wait_for_timeout(2200); row.locator("[data-act=say]").click()
    pg.wait_for_selector(".row[data-sid=short-a] .verdict, .row[data-sid=short-a] .err", timeout=180000); print(row.locator(".out").inner_text()[:150]); ok(row.locator(".verdict").count() == 1, "mic: listener verdict")
    row.scroll_into_view_if_needed(); pg.screenshot(path=f"{out}/verdict-desktop.png")
    pg.locator("#tab-compare").click(); pg.wait_for_selector(".crow", timeout=90000); pg.wait_for_timeout(800)
    srcs = pg.evaluate("[...document.querySelectorAll('[data-src]')].map(b=>b.dataset.src)")
    res = pg.evaluate("""async(u)=>{const o=[];for(const s of u){const r=await fetch(s);o.push([s,r.status,(await r.arrayBuffer()).byteLength]);}return o}""", srcs)
    ok(len(srcs) > 100 and all(s == 200 and n > 100 for _, s, n in res), f"compare: {len(srcs)} players, all 200")
    ok(not pg.locator("[data-kind=rumi] .play").count(), "no Rumi clips"); ok("YouTube" not in pg.content(), "no YouTube text")
    pg.locator("#cmp-attr summary").click(); pg.wait_for_timeout(500); ok("VCTK" in pg.inner_text("#cmp-attr-text"), "attribution loads")
    pg.screenshot(path=f"{out}/compare-desktop.png")
    c2 = b.new_context(viewport={"width": 360, "height": 740}); m = c2.new_page(); m.on("console", lambda x: errs.append(x.text) if x.type == "error" else None)
    m.goto(url); m.wait_for_selector(".row"); m.wait_for_timeout(1200); ok(m.evaluate("document.documentElement.scrollWidth<=360"), "360 Sounds no overflow"); m.screenshot(path=f"{out}/sounds-360.png")
    m.locator("#tab-compare").click(); m.wait_for_selector(".crow", timeout=90000); m.wait_for_timeout(500); ok(m.evaluate("document.documentElement.scrollWidth<=360"), "360 Compare no overflow"); m.screenshot(path=f"{out}/compare-360.png")
    ok(not [e for e in errs if "favicon" not in e], f"no console errors {errs[:3]}"); ok(not [x for x in bad if "favicon" not in x[1]], f"no 4xx/5xx {bad[:3]}")
    b.close()
print("FAILED" if fails else "ALL PASS"); sys.exit(1 if fails else 0)
