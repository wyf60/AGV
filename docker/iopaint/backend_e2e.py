"""End-to-end through our NestJS backend (4000) -> IOPaint container (8080)."""
import base64, io, time
from PIL import Image
import requests

API = "http://localhost:4000/api/canvas"
SRC = "http://localhost:4000/api/files/static/canvas/df257e0e-0c4f-4f94-826f-e6a19c1b1fca.png"

# source dimensions (for a matching erase mask)
s = requests.get(SRC, timeout=30); s.raise_for_status()
src = Image.open(io.BytesIO(s.content)).convert("RGB")
W, H = src.size
print(f"source {W}x{H} ({len(s.content)} bytes)")

print("== POST /image/super-res (RealESRGAN x2) ==")
t = time.time()
r = requests.post(f"{API}/image/super-res", json={"imageUrl": SRC, "scale": 2}, timeout=120)
print("status", r.status_code, "%.2fs" % (time.time() - t), r.text[:200])
r.raise_for_status()
out_url = r.json()["imageUrl"]
o = requests.get(out_url, timeout=30); o.raise_for_status()
up = Image.open(io.BytesIO(o.content))
print(f"  -> {out_url[-40:]}  {up.size}  upscaled={up.size[0] > W}")

print("== POST /image/erase (LaMa) ==")
mask = Image.new("L", (W, H), 0)
# erase a centered rectangle (~1/3 of the image)
x0, y0, x1, y1 = W // 3, H // 3, 2 * W // 3, 2 * H // 3
for x in range(x0, x1):
    for y in range(y0, y1):
        mask.putpixel((x, y), 255)
buf = io.BytesIO(); mask.save(buf, format="PNG")
mask_b64 = "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()
t = time.time()
r = requests.post(f"{API}/image/erase", json={"imageUrl": SRC, "mask": mask_b64}, timeout=120)
print("status", r.status_code, "%.2fs" % (time.time() - t), r.text[:200])
r.raise_for_status()
er_url = r.json()["imageUrl"]
e = requests.get(er_url, timeout=30); e.raise_for_status()
erased = Image.open(io.BytesIO(e.content))
print(f"  -> {er_url[-40:]}  {erased.size}  reachable={e.status_code == 200}")

print("BACKEND_OK")
