"""Smoke test the IOPaint container API exactly like the NestJS backend does."""
import base64, io, time, sys
from PIL import Image
import requests

BASE = "http://127.0.0.1:8080"


def b64(img: Image.Image) -> str:
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode()


def decode(resp) -> Image.Image:
    ct = resp.headers.get("content-type", "")
    if "application/json" in ct:
        j = resp.json()
        raw = j.get("image") or j.get("result") or j.get("data")
        raw = raw.split("base64,")[-1]
        data = base64.b64decode(raw)
    else:
        data = resp.content
    return Image.open(io.BytesIO(data))


# 256x256 white canvas with a red square in the middle.
src = Image.new("RGB", (256, 256), (255, 255, 255))
for x in range(96, 160):
    for y in range(96, 160):
        src.putpixel((x, y), (220, 30, 30))

# mask: white where the red square is (region to erase), black elsewhere.
mask = Image.new("L", (256, 256), 0)
for x in range(90, 166):
    for y in range(90, 166):
        mask.putpixel((x, y), 255)

print("== inpaint (LaMa erase) ==")
t = time.time()
r = requests.post(f"{BASE}/api/v1/inpaint", json={
    "image": b64(src), "mask": b64(mask),
    "ldm_steps": 25, "hd_strategy": "Crop",
    "hd_strategy_crop_trigger_size": 800, "hd_strategy_crop_margin": 128,
}, timeout=120)
print("status", r.status_code, "elapsed %.2fs" % (time.time() - t))
r.raise_for_status()
out = decode(r)
# center pixel should no longer be strongly red after erase
cx = out.getpixel((128, 128))
print("result size", out.size, "center px", cx, "-> red removed:", cx[0] - max(cx[1], cx[2]) < 60)

print("== run_plugin_gen_image (RealESRGAN x2) ==")
t = time.time()
r = requests.post(f"{BASE}/api/v1/run_plugin_gen_image", json={
    "name": "RealESRGAN", "image": b64(src), "scale": 2,
}, timeout=120)
print("status", r.status_code, "elapsed %.2fs" % (time.time() - t))
r.raise_for_status()
up = decode(r)
print("input 256x256 -> output", up.size, "-> upscaled:", up.size[0] >= 480)

print("ALL_OK")
