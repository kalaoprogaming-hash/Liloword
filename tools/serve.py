"""Petit serveur local pour les tests : python3 tools/serve.py docs 8766"""
import functools
import http.server
import pathlib
import sys

ROOT = pathlib.Path(sys.argv[1]).resolve()
PORT = int(sys.argv[2])


class H(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      '.webmanifest': 'application/manifest+json', '.js': 'text/javascript', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8'}

    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def log_message(self, *a):
        pass


http.server.ThreadingHTTPServer(('127.0.0.1', PORT), functools.partial(H, directory=str(ROOT))).serve_forever()
