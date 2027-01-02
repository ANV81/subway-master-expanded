"""Check that a new local release cannot be served as stale browser code."""
import threading
import urllib.request
from launch_subway import make_server

with make_server(0) as server:
    worker = threading.Thread(target=server.serve_forever, daemon=True)
    worker.start()
    try:
        base = f"http://127.0.0.1:{server.server_port}"
        for path in ("/", "/index.html", "/drive3d/index.html?v=test",
                     "/drive3d/route.js?v=test", "/js/terrain-transitions.js?v=test"):
            url = base + path
            with urllib.request.urlopen(url, timeout=10) as response:
                modified = response.headers["Last-Modified"]
                assert "no-store" in response.headers["Cache-Control"]
                content = response.read()
            request = urllib.request.Request(url, headers={"If-Modified-Since": modified})
            with urllib.request.urlopen(request, timeout=10) as response:
                assert response.status == 200
                assert response.read() == content
        print("Launcher: five executable asset URLs bypass stale cache and conditional 304.")
    finally:
        server.shutdown()
        worker.join(timeout=10)
