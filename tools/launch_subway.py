"""Run a loopback-only HTTP server and open the browser once it serves the game."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import socket
import sys
import threading
import urllib.request
from urllib.parse import urlsplit
import webbrowser

ROOT = Path(__file__).resolve().parent.parent

class LoopbackHTTPServer(ThreadingHTTPServer):
    # Windows SO_REUSEADDR can bind over an existing listener. Request
    # exclusive ownership before bind so a second launcher falls back
    # instead of competing with the first server. POSIX can safely reuse
    # recently closed addresses (TIME_WAIT), but not live listeners.
    allow_reuse_address = sys.platform != "win32"
    allow_reuse_port = False

    def server_bind(self):
        if sys.platform == "win32":
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


class GameHTTPHandler(SimpleHTTPRequestHandler):
    # Local releases can be installed in-place or moved between folders served
    # at the same address. Never mix cached executable assets across releases.
    def _code_asset(self):
        path = urlsplit(self.path).path
        return path.endswith(("/", ".html", ".js", ".css"))

    def send_head(self):
        if self._code_asset() and "If-Modified-Since" in self.headers:
            del self.headers["If-Modified-Since"]
        return super().send_head()

    def end_headers(self):
        if self._code_asset():
            self.send_header("Cache-Control", "no-store, max-age=0")
        super().end_headers()


def make_server(port=8001):
    handler = partial(GameHTTPHandler, directory=str(ROOT))
    for candidate in (port, 0):
        try:
            return LoopbackHTTPServer(("127.0.0.1", candidate), handler)
        except OSError:
            if candidate == 0:
                raise

def launch(port=8001, open_browser=True):
    if not (ROOT / "index.html").is_file():
        raise RuntimeError("index.html is missing")
    with make_server(port) as server:
        url = f"http://127.0.0.1:{server.server_port}/"
        worker = threading.Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            with urllib.request.urlopen(url, timeout=10) as response:
                if response.status != 200:
                    raise RuntimeError(f"Server returned HTTP {response.status}")
            if not worker.is_alive():
                raise RuntimeError("HTTP server stopped during startup")
            print(f"NYC Metro Train Builder is ready at {url}", flush=True)
            if open_browser:
                webbrowser.open(url)
            while worker.is_alive():
                worker.join(timeout=1)
            raise RuntimeError("HTTP server exited unexpectedly")
        except KeyboardInterrupt:
            print("\nServer stopped.")
        finally:
            server.shutdown()

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8001)
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    launch(args.port, not args.no_browser)
