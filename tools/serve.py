"""Dev server: like `python3 -m http.server`, but an update can never mix with stale cached modules.
index.html loads the game from /v<newest change>/src/..., so every edit gives all modules and assets new addresses
(Safari keeps old ES modules without re-checking them, and ignores Clear-Site-Data)."""
import http.server, io, os, re, sys

def version():
    return max(int(os.stat(os.path.join(d, f)).st_mtime) for top in ('src', 'assets') for d, _, fs in os.walk(top) for f in fs)

# page errors from whichever browser is playing are printed in this terminal (local only; not in the published page)
REPORT = '''<script>(() => { const send = (t) => fetch('/__log', { method: 'POST', body: String(t).slice(0, 1500) }).catch(() => {});
addEventListener('error', (e) => send('ERROR ' + (e.message || 'failed to load ' + (e.target.src || e.target.href)) + ' ' + (e.error?.stack || '')), true);
addEventListener('unhandledrejection', (e) => send('REJECTED ' + (e.reason?.stack || e.reason)));
const ce = console.error; console.error = (...a) => { send('CONSOLE ' + a.map((x) => x?.stack ? x.message + ' ' + x.stack : x).join(' ')); ce(...a); };
addEventListener('load', () => setTimeout(() => send('page ok, canvases: ' + document.querySelectorAll('canvas').length + ', loading hidden: ' + document.getElementById('loading').classList.contains('hidden')), 8000)); })();</script>'''

class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()
    def do_POST(self):
        text = self.rfile.read(min(int(self.headers.get('Content-Length') or 0), 8000)).decode('utf-8', 'replace') if self.path == '/__log' else ''
        print('[page]', self.headers.get('User-Agent', '')[-40:], '|', text, flush=True); self.send_response(204); self.end_headers()
    def translate_path(self, path):
        return super().translate_path(re.sub(r'^/v\d+/', '/', path))
    def send_head(self):
        if self.path.split('?')[0] not in ('/', '/index.html'): return super().send_head()
        with open('index.html', encoding='utf-8') as f: html = f.read()
        page = html.replace('<script type="importmap">', REPORT + '<script type="importmap">').replace('src="src/main.js"', f'src="v{version()}/src/main.js"').encode()
        self.send_response(200); self.send_header('Content-Type', 'text/html; charset=utf-8'); self.send_header('Content-Length', str(len(page))); self.end_headers()
        return io.BytesIO(page)

http.server.ThreadingHTTPServer(('127.0.0.1', int(sys.argv[1]) if len(sys.argv) > 1 else 8080), Handler).serve_forever()
