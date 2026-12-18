"""Share build check. Usage: python3 test/e2e_share.py [URL]  (default: serves dist-share/ locally). Screenshots in test/out-share/."""
import sys, json, subprocess, time, os, numpy as np, soundfile as sf
from playwright.sync_api import sync_playwright
here = os.path.dirname(os.path.abspath(__file__)); out = f"{here}/out-share"; os.makedirs(out, exist_ok=True)
url = sys.argv[1] if len(sys.argv) > 1 else None; srv = None
if not url:
    srv = subprocess.Popen([sys.executable, "-m", "http.server", "5199", "-d", f"{here}/../dist-share", "-b", "127.0.0.1"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1); url = "http://127.0.0.1:5199/"
y, sr = sf.read(f"{here}/fixtures/clip0_short-a_plain.wav", dtype="float32"); sf.write(f"{out}/fakemic.wav", np.concatenate([np.zeros(6400, np.float32), y, np.zeros(16000, np.float32)]), 16000)
fails = []; ok = lambda c, m: (print(("PASS " if c else "FAIL ") + m), None if c else fails.append(m))
with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", f"--use-file-for-fake-audio-capture={out}/fakemic.wav", "--autoplay-policy=no-user-gesture-required"])
    ctx = b.new_context(viewport={"width": 1280, "height": 900}); pg = ctx.new_page(); errs = []; bad = []
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None); pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("response", lambda r: bad.append((r.status, r.url)) if r.status >= 400 else None)
    pg.goto(url); pg.wait_for_selector(".row"); pg.wait_for_timeout(1500)
    ok(pg.locator(".row").count() == 47, "Sounds tab: 47 rows"); ok(pg.locator("[data-act=gen]").count() == 0, "Generate hidden")
    ok("full internal app" in pg.inner_text("#status"), "one-line note shown")
    pg.screenshot(path=f"{out}/sounds-desktop.png")
    # takes load
    n = pg.evaluate("""async()=>{let k=0;for(const d of window.__lab.defs){const r=await fetch('./models/speaker/takes/'+d.sid+'.wav');if(r.ok)k++;}return k}"""); ok(n == 47, f"47 stored takes answer 200 ({n})")
    # listener, fake mic
    row = pg.locator(".row[data-sid=short-a]"); row.locator("[data-act=say]").click(); pg.wait_for_timeout(2200); row.locator("[data-act=say]").click()
    pg.wait_for_selector(".row[data-sid=short-a] .verdict, .row[data-sid=short-a] .err", timeout=60000); txt = row.locator(".out").inner_text(); print(txt[:160])
    ok(row.locator(".verdict").count() == 1, "listener gives a verdict on the fake mic")
    pg.locator("#tab-compare").click(); pg.wait_for_selector(".crow"); pg.wait_for_timeout(500)
    ok(pg.locator(".crow").count() == 47, "Compare tab: 47 rows")
    srcs = pg.evaluate("[...document.querySelectorAll('[data-src]')].map(b=>b.dataset.src)"); print(len(srcs), "players")
    res = pg.evaluate("""async(u)=>{const o=[];for(const s of u){const r=await fetch(s);const b=await r.arrayBuffer();o.push([s,r.status,b.byteLength]);}return o}""", srcs)
    ok(all(s == 200 and n > 100 for _, s, n in res), f"every player source answers 200 ({sum(1 for _,s,_ in res if s==200)}/{len(res)})")
    dec = pg.evaluate("""async(u)=>{let k=0;const c=new AudioContext();for(const s of u){try{await c.decodeAudioData(await (await fetch(s)).arrayBuffer());k++}catch(e){}}return k}""", srcs); ok(dec == len(srcs), f"every clip decodes ({dec}/{len(srcs)})")
    nd = len(srcs) - 47 - pg.locator("[data-kind=rumi] .play").count(); print("dataset players", pg.locator("[data-kind=dataset] .play").count(), "rumi players", pg.locator("[data-kind=rumi] .play").count(), "none-in-build", pg.locator("[data-kind=dataset] .none").count())
    ok(pg.locator("text=none in this build").count() == pg.locator("[data-kind=dataset] .none").count() > 0, "empty dataset slots say 'none in this build'")
    ok("YouTube clip, standard" not in pg.content(), "no standard-licence clip text in page")
    pg.locator("#cmp-attr summary").click(); pg.wait_for_timeout(500); ok("BSD 2-Clause" in pg.inner_text("#cmp-attr-text"), "ATTRIBUTION panel loads")
    pg.screenshot(path=f"{out}/compare-desktop.png")
    pg.locator(".chipb").first.click(); pg.locator("#cmp-copy").click(); pg.wait_for_timeout(400); print(pg.inner_text("#cmp-msg")[:100])
    ctx2 = b.new_context(viewport={"width": 360, "height": 740}); m = ctx2.new_page(); m.on("console", lambda x: errs.append(x.text) if x.type == "error" else None)
    m.goto(url); m.wait_for_selector(".row"); m.wait_for_timeout(1200)
    ok(m.evaluate("document.documentElement.scrollWidth<=360"), "360 px Sounds: no horizontal overflow"); m.screenshot(path=f"{out}/sounds-360.png")
    m.locator("#tab-compare").click(); m.wait_for_selector(".crow"); m.wait_for_timeout(500)
    ok(m.evaluate("document.documentElement.scrollWidth<=360"), "360 px Compare: no horizontal overflow"); m.screenshot(path=f"{out}/compare-360.png")
    ok(not [e for e in errs if "favicon" not in e], f"no console errors {errs[:3]}"); ok(not [x for x in bad if "favicon" not in x[1]], f"no 4xx/5xx {bad[:3]}")
    b.close()
if srv: srv.terminate()
print("FAILED" if fails else "ALL PASS"); sys.exit(1 if fails else 0)
