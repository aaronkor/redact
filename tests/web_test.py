"""Test the hosted build. Pass a URL to check a live deployment instead."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright
import json, os, re, sys, threading

headers={h["key"]:h["value"] for h in json.loads(Path("vercel.json").read_text(encoding="utf-8"))["headers"][0]["headers"]}
meta=re.search(r'Content-Security-Policy" content="([^"]+)"',Path("src/index.html").read_text(encoding="utf-8"))[1]
assert headers["Content-Security-Policy"]==meta+"; frame-ancestors 'none'","Keep both policies the same"

class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        for k,v in headers.items(): self.send_header(k,v)
        super().end_headers()
    def copyfile(self,source,output):
        try: super().copyfile(source,output)
        except ConnectionError: pass # The browser stops loading a refused frame.
    def log_message(self,*args): pass

def serve():
    server=ThreadingHTTPServer(("127.0.0.1",0),partial(Handler,directory="dist/web"))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    return f"http://127.0.0.1:{server.server_port}/"

def run(url):
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"),headless=True)
        context=browser.new_context(viewport={"width":1366,"height":850},accept_downloads=True)
        requests=[];errors=[]
        context.on("request",lambda r:requests.append(r.url) if r.url.startswith(("http:","https:","ws:","wss:")) else None)
        p=context.new_page()
        p.on("pageerror",lambda e:errors.append(str(e)))
        p.on("websocket",lambda s:requests.append(s.url))
        response=p.goto(url)
        assert response.ok,response.status
        for k,v in headers.items(): assert response.headers.get(k.lower())==v,(k,response.headers.get(k.lower()))
        assert p.is_visible("#privacy") and p.is_visible("#offlineCopy") and not p.is_visible("#connection")
        assert "disconnect from the internet" in p.inner_text("#proof")
        assert p.get_attribute("#privacy nav a","href").startswith("https://github.com/aaronkor/redact/tree/")
        # Everything after this point runs without a network.
        context.set_offline(True)
        p.wait_for_selector("#connection:visible")
        p.click("#sample");p.wait_for_selector("#prepare:enabled",timeout=60000)
        p.click("#ocr");p.select_option("#ocrScope","one");p.click("#startOcr")
        p.wait_for_selector("#readOcr:visible",timeout=180000)
        p.wait_for_selector("#prepare:enabled",timeout=60000)
        p.click("#prepare");p.click("#build");p.wait_for_selector("#finalPanel:visible",timeout=120000)
        p.check("#approved")
        with p.expect_download() as d: p.click("#save")
        assert Path(d.value.path()).read_bytes().startswith(b"%PDF-")
        page_requests=[r for r in requests if not r.endswith("/favicon.ico")]
        assert page_requests==[p.url],page_requests
        assert not errors,errors
        context.set_offline(False)
        # Another site must not be able to show the app inside its own page.
        outer=browser.new_page()
        outer.set_content(f'<iframe src="{url}"></iframe>')
        outer.wait_for_timeout(3000)
        assert all(f.locator("#home").count()==0 for f in outer.frames[1:]),"The app can be framed"
        browser.close()
    print("Hosted build passed: one request, then fully offline.",url)

if __name__=="__main__": run(sys.argv[1] if len(sys.argv)>1 else serve())
