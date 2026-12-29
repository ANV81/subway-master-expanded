"""Portable smoke test of the Windows launcher's shared Python server helper."""
import threading
import urllib.request
from launch_subway import make_server

with make_server(8001) as occupied, make_server(occupied.server_port) as server:
    assert server.server_port != occupied.server_port
    worker = threading.Thread(target=server.serve_forever, daemon=True)
    worker.start()
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{server.server_port}/", timeout=10) as response:
            assert response.status == 200
            assert b"NYC Metro Train Builder" in response.read()
        print(f"Occupied-port fallback and HTTP readiness passed ({server.server_port}).")
    finally:
        server.shutdown()
        worker.join()
