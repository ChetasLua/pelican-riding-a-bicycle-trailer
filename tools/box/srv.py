#!/usr/bin/env python3
"""File drop for the GPU box (stdlib). PUT /f/<name> stores a file in /root/pel/drop, GET /f/<name> returns it.
Header X-Token must match PEL_TOKEN. Commands run through gpu_rental_exec, not here."""
import os, sys
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
D = '/root/pel/drop'; os.makedirs(D, exist_ok=True)
TOK = os.environ.get('PEL_TOKEN', '')
class H(BaseHTTPRequestHandler):
    def ok(self):
        if self.headers.get('X-Token') != TOK: self.send_response(403); self.end_headers(); return False
        return True
    def path_of(self):
        n = os.path.basename(self.path.split('?')[0])
        return os.path.join(D, n)
    def do_PUT(self):
        if not self.ok(): return
        n = int(self.headers.get('Content-Length', 0)); p = self.path_of(); tmp = p + '.part'
        with open(tmp, 'wb') as f:
            while n > 0:
                b = self.rfile.read(min(n, 1 << 20)); f.write(b); n -= len(b)
        os.replace(tmp, p); self.send_response(200); self.end_headers(); self.wfile.write(b'ok')
    def do_GET(self):
        if not self.ok(): return
        p = self.path_of()
        if not os.path.isfile(p): self.send_response(404); self.end_headers(); return
        self.send_response(200); self.send_header('Content-Length', str(os.path.getsize(p))); self.end_headers()
        with open(p, 'rb') as f:
            while True:
                b = f.read(1 << 20)
                if not b: break
                self.wfile.write(b)
    def log_message(self, *a): pass
ThreadingHTTPServer(('127.0.0.1', 8765), H).serve_forever()
