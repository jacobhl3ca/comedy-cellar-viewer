#!/opt/homebrew/bin/python3
"""Scroll guard (row 42). Serves public/ and drives the page at 390x844 with touch.
Chromium: real swipes through CDP Input.dispatchTouchEvent (scrollLeft / scrollY must grow).
WebKit: Playwright has no touch swipe, so synthetic touch events check the pull-to-refresh state
(no pull from a strip or a sideways move; the #page-wrap offset clears on touchcancel).
Run on the mini: python3 tests/scroll.check.py"""
import http.server, os, socketserver, sys, threading, functools
from playwright.sync_api import sync_playwright
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public")
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), functools.partial(Q, directory=ROOT))
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f"http://127.0.0.1:{srv.server_address[1]}/"
bad = 0
def chk(name, ok, info=""):
    global bad
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if info else ""))
    if not ok: bad += 1

def swipe(cdp, x1, y1, x2, y2, steps=8):
    def ev(t, x, y):
        cdp.send("Input.dispatchTouchEvent", {"type": t, "touchPoints": [{"x": x, "y": y}] if t != "touchEnd" else []})
    ev("touchStart", x1, y1)
    for i in range(1, steps + 1):
        ev("touchMove", x1 + (x2 - x1) * i / steps, y1 + (y2 - y1) * i / steps)
    ev("touchEnd", x2, y2)

def center(pg, sel):
    b = pg.locator(sel).first.bounding_box()
    return b["x"] + b["width"] / 2, b["y"] + b["height"] / 2, b

def ctxpage(b):
    c = b.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True, service_workers="block")
    pg = c.new_page()
    pg.goto(BASE, wait_until="domcontentloaded")
    pg.wait_for_selector("#page-wrap", state="attached", timeout=20000)
    pg.wait_for_timeout(2500)
    return c, pg

def chromium_paths(b):
    c, pg = ctxpage(b)
    cdp = c.new_cdp_session(pg)
    def strips(tag):
        for sel in (".venue-source-tabs", ".day-tabs"):
            ov = pg.evaluate(f"(()=>{{const e=document.querySelector('{sel}');return e?e.scrollWidth-e.clientWidth:-1}})()")
            if ov <= 0:
                chk(f"chromium {tag} {sel} swipe", True, "SKIP no overflow today"); continue
            x, y, bb = center(pg, sel)
            before = pg.evaluate(f"document.querySelector('{sel}').scrollLeft")
            swipe(cdp, bb["x"] + bb["width"] - 20, y, bb["x"] + 20, y)
            pg.wait_for_timeout(400)
            after = pg.evaluate(f"document.querySelector('{sel}').scrollLeft")
            chk(f"chromium {tag} {sel} swipe left", after > before, f"{before}->{after}")
            pg.evaluate(f"document.querySelector('{sel}').scrollLeft=0")
    def listscroll(tag):
        pg.evaluate("window.scrollTo(0,0)")
        swipe(cdp, 195, 700, 195, 200, 10)
        pg.wait_for_timeout(500)
        y = pg.evaluate("window.scrollY")
        chk(f"chromium {tag} list swipe up", y > 0, f"scrollY={y}")
        pg.evaluate("window.scrollTo(0,0)")
    strips("fresh"); listscroll("fresh")
    swipe(cdp, 195, 300, 195, 520, 10)  # 100px+ pull at top
    pg.wait_for_timeout(2500)
    strips("after pull"); listscroll("after pull")
    pg.evaluate("document.getElementById('modal-overlay').classList.remove('hidden')")
    pg.wait_for_timeout(200)
    pg.evaluate("document.getElementById('modal-overlay').classList.add('hidden')")
    strips("after modal"); listscroll("after modal")
    c.close()

SYN = """([sx,sy,ex,ey,end])=>new Promise(res=>{
  const el=document.elementFromPoint(sx,sy)||document.body;
  const mk=(t,x,y)=>{const e=new Event(t,{bubbles:true,cancelable:true});const tt={identifier:1,target:el,clientX:x,clientY:y,pageX:x,pageY:y};
    const l=(t==='touchstart'||t==='touchmove')?[tt]:[];Object.defineProperty(e,'touches',{value:l});Object.defineProperty(e,'changedTouches',{value:[tt]});return e;};
  window.scrollTo(0,0);
  el.dispatchEvent(mk('touchstart',sx,sy));
  for(let i=1;i<=6;i++) el.dispatchEvent(mk('touchmove',sx+(ex-sx)*i/6,sy+(ey-sy)*i/6));
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
    const t=document.getElementById('page-wrap').style.transform;
    el.dispatchEvent(mk(end,ex,ey));
    setTimeout(()=>res({during:t,after:document.getElementById('page-wrap').style.transform,refreshing:document.getElementById('ptr-indicator').classList.contains('refreshing')}),50);
  }));
})"""

def webkit_ptr(b):
    c, pg = ctxpage(b)
    sx = pg.evaluate("(()=>{const r=document.querySelector('.venue-source-tabs').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()")
    d = pg.evaluate(SYN, [sx[0], sx[1], sx[0], sx[1] + 200, "touchend"])
    chk("webkit pull starting in venue strip does not move page", not d["during"] and not d["refreshing"], d)
    dt = pg.evaluate("(()=>{const r=document.querySelector('.day-tabs').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()")
    d = pg.evaluate(SYN, [dt[0], dt[1], dt[0], dt[1] + 200, "touchend"])
    chk("webkit pull starting in day strip does not move page", not d["during"] and not d["refreshing"], d)
    d = pg.evaluate(SYN, [300, 400, 40, 440, "touchend"])
    chk("webkit sideways move does not pull", not d["during"], d)
    d = pg.evaluate(SYN, [195, 400, 195, 600, "touchcancel"])
    chk("webkit touchcancel clears page-wrap offset", d["after"] in ("", "none") or d["after"] == "", d)
    d = pg.evaluate(SYN, [195, 400, 195, 600, "touchcancel"])
    c.close()

with sync_playwright() as p:
    for name, fn in (("chromium", chromium_paths), ("webkit", webkit_ptr)):
        try:
            br = getattr(p, name).launch(headless=True)
        except Exception as e:
            if name != "webkit": raise
            br = p.webkit.launch(headless=True, executable_path=os.path.expanduser("~/Library/Caches/ms-playwright/webkit-2370/pw_run.sh"))
        fn(br); br.close()
print("RESULT", "PASS" if not bad else f"FAIL ({bad})")
sys.exit(1 if bad else 0)
