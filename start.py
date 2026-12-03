import subprocess
import sys
import os
import time
import webbrowser
import urllib.request

base = os.path.dirname(os.path.abspath(__file__))

backend_dir = os.path.join(base, "backend")
frontend_dir = os.path.join(base, "frontend")

python_exe = sys.executable

print("Starting backend...")
backend = subprocess.Popen(
    [python_exe, "main.py"],
    cwd=backend_dir,
    creationflags=subprocess.CREATE_NEW_CONSOLE if sys.platform == "win32" else 0,
)

print("Starting frontend...")
frontend = subprocess.Popen(
    ["npm.cmd" if sys.platform == "win32" else "npm", "run", "dev"],
    cwd=frontend_dir,
    creationflags=subprocess.CREATE_NEW_CONSOLE if sys.platform == "win32" else 0,
)

print("\nBoth servers are starting up, waiting for frontend...")

# Try ports 3000 and 3001 — Vite uses whichever is free
url = None
for _ in range(30):
    time.sleep(1)
    for port in [3000, 3001, 3002]:
        try:
            urllib.request.urlopen(f"http://localhost:{port}", timeout=1)
            url = f"http://localhost:{port}"
            break
        except Exception:
            pass
    if url:
        break

if url:
    print(f"Opening {url} in your browser...")
    webbrowser.open(url)
else:
    print("Could not detect frontend URL — open http://localhost:3000 manually.")

print("\nClose this window or press Ctrl+C to stop both servers.\n")

try:
    backend.wait()
    frontend.wait()
except KeyboardInterrupt:
    print("\nShutting down...")
    backend.terminate()
    frontend.terminate()
