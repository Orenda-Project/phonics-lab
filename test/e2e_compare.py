"""Browser test for the Compare tab: loads, every player's audio file answers 200, marks and comments persist, copy/download work, no overflow or small targets at 360, no console errors.
usage: (npm run build and scripts/fetch-compare.sh first) python3 test/e2e_compare.py ; screenshots in test/out/compare_*.png"""
import json, os, sys, time, subprocess, urllib.request
from playwright.sync_api import sync_playwright
here = os.path.dirname(os.path.abspath(__file__)); root = os.path.dirname(here); out = f"{here}/out"; os.makedirs(out, exist_ok=True)
PORT = 5176; URL = f"http://127.0.0.1:{PORT}/"
srv = subprocess.Popen(["npx", "vite", "preview", "--port", str(PORT), "--strictPort"], cwd=root, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(3)
res = {}; fails = []
def check(name, ok, info=""):
    res[name] = info if ok else f"FAIL {info}"
    if not ok: fails.append(name)
try:
  with sync_playwright() as p:
    b = p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"], ); ctx = b.new_context(viewport={"width": 360, "height": 640}, permissions=["clipboard-read", "clipboard-write"]); pg = ctx.new_page(); logs = []
    pg.on("console", lambda m: logs.append(f"{m.type}: {m.text}") if m.type in ("error", "warning") else None); pg.on("pageerror", lambda e: logs.append(f"pageerror: {e}"))
    bad = []; pg.on("response", lambda r: bad.append((r.status, r.url)) if r.status >= 400 else None)
    pg.goto(URL); pg.wait_for_selector(".row"); check("sounds_tab_rows", pg.evaluate("document.querySelectorAll('.row').length") == 47)
    pg.click("#tab-compare"); pg.wait_for_function("document.querySelectorAll('.crow').length==47", timeout=15000)
    check("compare_rows", True, 47); check("sounds_hidden", pg.evaluate("document.querySelector('#app').hidden"))
    # every player: its audio file exists (fetch), and decodes with the browser
    r = pg.evaluate("""async()=>{const o=[];for(const b of document.querySelectorAll('.crow .play')){const u=b.dataset.src;const rs=await fetch(u);const buf=await rs.arrayBuffer();let dec=false;try{const c=new AudioContext();const a=await c.decodeAudioData(buf.slice(0));dec=a.duration>0.02;c.close()}catch(e){}o.push({u,s:rs.status,n:buf.byteLength,dec})}return o}""")
    check("players", len(r) > 100, len(r)); check("players_200", all(x["s"] == 200 for x in r), [x["u"] for x in r if x["s"] != 200][:5]); check("players_decode", all(x["dec"] for x in r), [x["u"] for x in r if not x["dec"]][:5])
    # per-source coverage from the DOM
    cov = pg.evaluate("""()=>{const f=k=>[...document.querySelectorAll('.crow')].filter(l=>l.querySelector(`.src[data-kind=${k}] .play`)).map(l=>l.dataset.sid);return {rumi:f('rumi'),model:f('model'),dataset:f('dataset')}}""")
    res["coverage"] = {k: len(v) for k, v in cov.items()}; allsid = pg.evaluate("[...document.querySelectorAll('.crow')].map(l=>l.dataset.sid)")
    res["none"] = {k: [s for s in allsid if s not in v] for k, v in cov.items()}
    # an actual play
    pg.locator(".crow[data-sid=cons-m] .src[data-kind=model] .play").click(); time.sleep(0.1); check("play_toggles", "Stop" in pg.inner_text(".crow[data-sid=cons-m] .src[data-kind=model] .play")); pg.locator(".crow[data-sid=cons-m] .src[data-kind=model] .play").click()
    # marks + comment, persistence
    li = pg.locator(".crow[data-sid=cons-m]"); li.scroll_into_view_if_needed(); li.locator("[data-f=model][data-v='Model not sure']").click(); li.locator("[data-f=best][data-v=Dataset]").click(); li.locator("textarea").fill("a little long, ends in n")
    pg.locator(".crow[data-sid=stop-p] [data-f=model][data-v='Model wrong']").click()
    check("aria_pressed", li.locator("[data-f=model][data-v='Model not sure']").get_attribute("aria-pressed") == "true"); check("count", "2 of 47" in pg.inner_text("#cmp-count"), pg.inner_text("#cmp-count"))
    pg.screenshot(path=f"{out}/compare_360_row.png")
    pg.reload(); pg.wait_for_function("document.querySelectorAll('.crow').length==47", timeout=15000)
    check("persist", pg.locator(".crow[data-sid=cons-m] textarea").input_value() == "a little long, ends in n" and pg.locator(".crow[data-sid=cons-m] [data-f=best][data-v=Dataset]").get_attribute("aria-pressed") == "true" and "2 of 47" in pg.inner_text("#cmp-count"), "after reload via #compare")
    # copy as text
    pg.click("#cmp-copy"); time.sleep(0.3); clip = pg.evaluate("navigator.clipboard.readText()"); res["clipboard"] = clip
    check("copy_text", "cons m" in clip and "Model not sure" in clip and "Best source: Dataset" in clip and "a little long" in clip and "stop p" in clip and "Reviewed 2 of 47" in clip)
    with pg.expect_download() as d1: pg.click("#cmp-txt")
    check("download_txt", open(d1.value.path()).read().strip() == clip.strip())
    with pg.expect_download() as d2: pg.click("#cmp-json")
    j = json.load(open(d2.value.path())); check("download_json", j["reviewed"] == 2 and j["reviews"]["cons-m"]["model"] == "Model not sure" and "rumi_clips" in j["reviews"]["cons-m"])
    # attribution visible
    pg.locator("#cmp-attr summary").scroll_into_view_if_needed(); pg.click("#cmp-attr summary"); pg.wait_for_function("!document.querySelector('#cmp-attr-text').textContent.startsWith('Loading')"); check("attribution", "Curious Learning" in pg.inner_text("#cmp-attr-text"))
    pg.screenshot(path=f"{out}/compare_360_credits.png")
    # layout at 360
    pg.evaluate("window.scrollTo(0,0)"); time.sleep(0.3); pg.screenshot(path=f"{out}/compare_360_top.png")
    check("overflow_360", not pg.evaluate("document.documentElement.scrollWidth>innerWidth"))
    sm = pg.evaluate("[...document.querySelectorAll('#compare button, #compare summary, #compare textarea, .tab')].filter(e=>e.offsetParent&&(e.getBoundingClientRect().height<44-0.5||e.getBoundingClientRect().width<44-0.5)).map(e=>e.outerHTML.slice(0,80))")
    check("small_targets_360", not sm, sm[:3])
    pg.evaluate("document.querySelectorAll('details.more').forEach(d=>d.open=true)"); check("overflow_360_open", not pg.evaluate("document.documentElement.scrollWidth>innerWidth"))
    pg.locator(".crow[data-sid=short-a]").scroll_into_view_if_needed(); pg.screenshot(path=f"{out}/compare_360_short-a.png")
    for w, h in ((600, 960), (1280, 800)):
        pg.set_viewport_size({"width": w, "height": h}); time.sleep(0.4); check(f"overflow_{w}", not pg.evaluate("document.documentElement.scrollWidth>innerWidth"))
    pg.evaluate("window.scrollTo(0,0)"); pg.locator(".crow[data-sid=cons-m]").scroll_into_view_if_needed(); pg.screenshot(path=f"{out}/compare_desktop_1280x800.png")
    pg.evaluate("window.scrollTo(0,0)"); pg.screenshot(path=f"{out}/compare_desktop_top.png")
    # contrast of text elements (computed, against the nearest opaque background)
    ct = pg.evaluate("""()=>{const lum=c=>{const[a,b,d]=c.map(v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4});return .2126*a+.7152*b+.0722*d};const rgb=s=>s.match(/[\\d.]+/g).map(Number);
      const bg=e=>{while(e){const c=rgb(getComputedStyle(e).backgroundColor);if(c.length<4||c[3]>0.9)if(!(c.length>=4&&c[3]===0))return c.slice(0,3);e=e.parentElement}return[255,255,255]};
      const bad=[];for(const e of document.querySelectorAll('#compare p,#compare b,#compare span,#compare h3,#compare h4,#compare summary,#compare label,#compare .chipb,#compare .btn,#compare pre')){if(!e.offsetParent||!e.textContent.trim())continue;const f=rgb(getComputedStyle(e).color).slice(0,3),g=bg(e),a=lum(f),c=lum(g),r=(Math.max(a,c)+.05)/(Math.min(a,c)+.05);if(r<4.5)bad.push([e.className,e.textContent.slice(0,30),r.toFixed(2)])}return bad.slice(0,8)}""")
    check("contrast_4.5", not ct, ct)
    # the old tab still works
    pg.set_viewport_size({"width": 360, "height": 640}); pg.click("#tab-sounds"); check("back_to_sounds", pg.evaluate("!document.querySelector('#app').hidden && document.querySelector('#compare').hidden"))
    res["http_errors"] = bad[:5]; check("no_http_errors", not bad, bad[:5]); errs = [l for l in logs if "favicon" not in l]; check("no_console_errors", not errs, errs[:5])
    b.close()
finally:
  srv.terminate()
print(json.dumps(res, indent=1, default=str)); json.dump(res, open(f"{out}/compare_result.json", "w"), indent=1, default=str); print("FAILED:" if fails else "ALL OK", fails); sys.exit(1 if fails else 0)
