#!/usr/bin/env python3
"""Static file server for the phonics-lab build (stdlib only). Internal use on spark.
Serves ./phonics-lab next to this file. HTTPS if spark.crt+spark.key exist, else HTTP.
Basic auth if .htpass exists (file holds the password; user name is "team").
The app runs wasm single-threaded, so no COOP/COEP headers are needed.
"""
import base64, hmac, http.server, os, ssl, sys
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "phonics-lab")
PORT = int(os.environ.get("PORT", "8747"))
USER = "team"
try:
    PASSWORD = open(os.path.join(HERE, ".htpass")).read().strip()
except OSError:
    PASSWORD = ""
EXPECT = "Basic " + base64.b64encode(f"{USER}:{PASSWORD}".encode()).decode()

class H(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
        ".wasm": "application/wasm", ".mjs": "text/javascript", ".js": "text/javascript",
        ".json": "application/json", ".onnx": "application/octet-stream", ".wav": "audio/wav",
        ".mp3": "audio/mpeg", ".md": "text/plain; charset=utf-8"}
    def __init__(self, *a, **k): super().__init__(*a, directory=ROOT, **k)
    def _authed(self):
        if not PASSWORD: return True
        return hmac.compare_digest(self.headers.get("Authorization", ""), EXPECT)
    def _deny(self):
        self.send_response(401); self.send_header("WWW-Authenticate", 'Basic realm="phonics-lab (internal)"')
        self.send_header("Content-Length", "0"); self.end_headers()
    def do_GET(self):
        if not self._authed(): return self._deny()
        super().do_GET()
    def do_HEAD(self):
        if not self._authed(): return self._deny()
        super().do_HEAD()
    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Robots-Tag", "noindex")
        super().end_headers()
    def log_message(self, fmt, *a):
        sys.stderr.write("%s %s\n" % (self.log_date_time_string(), fmt % a))

if __name__ == "__main__":
    srv = http.server.ThreadingHTTPServer(("0.0.0.0", PORT), H)
    crt, key = os.path.join(HERE, "spark.crt"), os.path.join(HERE, "spark.key")
    scheme = "http"
    if os.path.exists(crt) and os.path.exists(key):
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); ctx.load_cert_chain(crt, key)
        srv.socket = ctx.wrap_socket(srv.socket, server_side=True); scheme = "https"
    print(f"serving {ROOT} on {scheme}://0.0.0.0:{PORT} auth={'on' if PASSWORD else 'off'}", flush=True)
    srv.serve_forever()
