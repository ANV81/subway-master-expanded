"""Portable smoke test of the Windows launcher's shared Python server helper."""
import socket
import sys
import threading
import urllib.request
from launch_subway import make_server


def assert_ready(server):
    assert server.server_address[0] == "127.0.0.1"
    assert server.socket.getsockname()[0] == "127.0.0.1"
    if sys.platform == "win32":
        # Check the actual Winsock options, not just the class flags.
        assert server.socket.getsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE)
        assert not server.socket.getsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR)
    worker = threading.Thread(target=server.serve_forever, daemon=True)
    worker.start()
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{server.server_port}/", timeout=10) as response:
            assert response.status == 200
            assert b"NYC Metro Train Builder" in response.read()
    finally:
        server.shutdown()
        worker.join()


# Two BNS launchers must receive distinct listening ports, and each
# must still serve the actual game. Use an OS-selected first port so
# the test is independent of other activity on port 8001.
with make_server(0) as occupied, make_server(occupied.server_port) as server:
    assert server.server_port != occupied.server_port, "Second launcher reused a live port"
    assert_ready(occupied)
    assert_ready(server)

# An unrelated listener can also occupy the preferred port. It must
# remain reserved even if it does not set the BNS socket options.
with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as occupied:
    occupied.bind(("127.0.0.1", 0))
    occupied.listen()
    port = occupied.getsockname()[1]
    with make_server(port) as server:
        assert server.server_port != port, "Launcher reused an unrelated listener's port"
        assert_ready(server)

# A later socket requesting address reuse must not be able to acquire
# a BNS port while the server is still live.
with make_server(0) as occupied, socket.socket(socket.AF_INET, socket.SOCK_STREAM) as competing:
    competing.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        competing.bind(("127.0.0.1", occupied.server_port))
    except OSError:
        pass
    else:
        raise AssertionError("Another socket acquired a live BNS port")
    assert_ready(occupied)

print("Exclusive live ports, occupied-port fallback and HTTP readiness passed.")
