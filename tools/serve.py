"""Dev server: like `python3 -m http.server`, but browsers must re-check every file, so an update never mixes with
stale cached modules. Opening /?fresh also wipes whatever the browser cached for this address before."""
import http.server, sys

class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        if self.path.startswith('/?fresh'): self.send_header('Clear-Site-Data', '"cache"')
        super().end_headers()

http.server.ThreadingHTTPServer(('127.0.0.1', int(sys.argv[1]) if len(sys.argv) > 1 else 8080), Handler).serve_forever()
