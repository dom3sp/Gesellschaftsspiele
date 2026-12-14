#!/usr/bin/env python3
"""Kleiner Entwicklungs-Server fuer die Website.

Wie `py -m http.server`, schickt aber zusaetzlich "Cache-Control: no-store".
Ohne das liefert der Browser beim Testen oft noch die alte Fassung von
js/*.js und css/style.css aus, obwohl die Datei laengst geaendert ist.

    py tools/devserver.py 8095
"""
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer


class NoCacheHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, must-revalidate')
        super().end_headers()


if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8095
    print(f'Kartentisch-Entwicklungsserver auf http://localhost:{port} (ohne Browser-Cache)')
    ThreadingHTTPServer(('127.0.0.1', port), NoCacheHandler).serve_forever()
