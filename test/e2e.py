"""Browser test: load, play, generate (all 47 vs stored takes), listener parity vs Python, fake-mic Say it. Screenshots in test/out/.
usage: (npm run build first) python3 test/e2e.py ; needs test/fixtures from make_fixtures.py"""
import json, os, sys, time, subprocess, numpy as np, soundfile as sf
from playwright.sync_api import sync_playwright
here = os.path.dirname(os.path.abspath(__file__)); root = os.path.dirname(here); out = f"{here}/out"; os.makedirs(out, exist_ok=True)
URL = "http://127.0.0.1:5174/"; PM = os.path.expanduser("~/Documents/free_work/phonics-model")
srv = subprocess.Popen(["npx", "vite", "preview"], cwd=root, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(3)
# fake microphone: 0.4 s silence + the short-a take + silence, looped by chrome
y, sr = sf.read(f"{here}/fixtures/clip0_short-a_plain.wav", dtype="float32"); sf.write(f"{out}/fakemic.wav", np.concatenate([np.zeros(6400, np.float32), y, np.zeros(16000, np.float32)]), 16000)
res = {}
try:
  with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", f"--use-file-for-fake-audio-capture={out}/fakemic.wav", "--autoplay-policy=no-user-gesture-required"])
    ctx = b.new_context(viewport={"width": 360, "height": 640}, permissions=["microphone"]); pg = ctx.new_page(); logs = []
    pg.on("console", lambda m: logs.append(f"{m.type}: {m.text}")); pg.on("pageerror", lambda e: logs.append(f"pageerror: {e}"))
    pg.goto(URL); pg.wait_for_selector(".row"); pg.wait_for_function("document.querySelectorAll('.row').length==47"); time.sleep(1.5)
    pg.screenshot(path=f"{out}/mobile_360x640_top.png")
    res["rows"] = pg.evaluate("document.querySelectorAll('.row').length"); res["status"] = pg.inner_text("#status")
    # play a take
    pg.click(".row[data-sid=stop-p] [data-act=play]"); time.sleep(0.6)
    # generate one through the UI
    pg.click(".row[data-sid=cons-s] [data-act=gen]"); pg.wait_for_function("document.querySelector('.row[data-sid=cons-s] .out').textContent.includes('Generated in')", timeout=120000)
    res["ui_generate"] = pg.inner_text(".row[data-sid=cons-s] .out"); pg.locator(".row[data-sid=cons-s]").scroll_into_view_if_needed(); pg.screenshot(path=f"{out}/mobile_360x640_generate.png")
    # generate all 47 and compare with stored takes
    r = pg.evaluate("""async()=>{const L=window.__lab,o=[];for(const d of L.defs){const t0=performance.now();const y=await L.speaker.generate(d);const ref=L.parseWav(await (await fetch('./models/speaker/takes/'+d.sid+'.wav')).arrayBuffer()).samples;
      let md=0;const n=Math.min(y.length,ref.length);for(let i=0;i<n;i++)md=Math.max(md,Math.abs(y[i]-ref[i]));o.push({sid:d.sid,len:y.length,rlen:ref.length,md,ms:performance.now()-t0});}return o}""")
    res["gen_exact_len"] = sum(x["len"] == x["rlen"] for x in r); res["gen_md_lt_0.005"] = sum(x["len"] == x["rlen"] and x["md"] < 0.005 for x in r); res["gen_md_max"] = max(x["md"] for x in r); res["gen_ms_mean"] = round(float(np.mean([x["ms"] for x in r])))
    res["gen_bad"] = [(x["sid"], x["len"], x["rlen"], round(x["md"], 4)) for x in r if not (x["len"] == x["rlen"] and x["md"] < 0.005)]
    # listener parity
    ref = json.load(open(f"{here}/fixtures/listener_ref.json")); par = []
    for c in ref:
        w, _ = sf.read(f"{here}/fixtures/{c['file']}", dtype="float32")
        o = pg.evaluate("""async([w,ask])=>{const L=window.__lab,x=Float32Array.from(w);const lm=L.prepare(x);const v=await L.listener.judge(x,ask);return {lm:Array.from(lm),v,cf:L.condFeatures(L.trim(x))}}""", [w.tolist(), c["ask"]])
        par.append({"file": c["file"], "logmel_maxdiff": float(np.max(np.abs(np.array(o["lm"]) - np.array(c["logmel"])))), "p_diff": abs(o["v"]["pCorrect"] - c["p_correct"]), "condfeat_diff": float(np.max(np.abs(np.array(o["cf"]) - np.array(c["condfeat"])))),
                    "verdict_js": o["v"]["verdict"], "verdict_py": c["verdict"], "cond": (o["v"]["condition"], c["condition"]), "top3": (o["v"]["top3"], c["top3"])})
    res["parity"] = par
    # real mic path (fake device)
    pg.click(".row[data-sid=short-a] [data-act=say]"); time.sleep(2.0); pg.click(".row[data-sid=short-a] [data-act=say]")
    pg.wait_for_function("document.querySelector('.row[data-sid=short-a] .out').classList.contains('verdict')", timeout=30000)
    res["mic_verdict"] = pg.inner_text(".row[data-sid=short-a] .out"); pg.locator(".row[data-sid=short-a]").scroll_into_view_if_needed(); pg.screenshot(path=f"{out}/mobile_360x640_verdict.png")
    pg.evaluate("window.scrollTo(0,0)"); pg.screenshot(path=f"{out}/mobile_360x640_full.png", full_page=False)
    # desktop
    pg.set_viewport_size({"width": 1280, "height": 800}); time.sleep(1); pg.evaluate("window.scrollTo(0,0)"); pg.screenshot(path=f"{out}/desktop_1280x800_top.png")
    pg.locator(".row[data-sid=short-a]").scroll_into_view_if_needed(); pg.screenshot(path=f"{out}/desktop_1280x800_verdict.png")
    # machine check: overflow + target sizes at 360
    pg.set_viewport_size({"width": 360, "height": 640}); time.sleep(0.5)
    res["overflow_x_360"] = pg.evaluate("document.documentElement.scrollWidth>innerWidth")
    res["small_targets"] = pg.evaluate("[...document.querySelectorAll('button,select')].filter(e=>{const r=e.getBoundingClientRect();return r.height<44||r.width<44}).length")
    res["console"] = [l for l in logs if not l.startswith("log")][:8]
    b.close()
finally:
  srv.terminate()
print(json.dumps(res, indent=1, default=str)); json.dump(res, open(f"{out}/result.json", "w"), indent=1, default=str)
