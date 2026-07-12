# IOPaint GPU sidecar — LaMa erase + RealESRGAN super-resolution.
# Base image pulled via the docker.1ms.run mirror (Docker Hub is blocked locally).
# Torch + CUDA 12.1 come preinstalled in the pytorch runtime image.
FROM docker.m.daocloud.io/pytorch/pytorch:2.5.1-cuda12.1-cudnn9-runtime

# NOTE: this host reaches the internet via a local proxy (127.0.0.1:1080) that is
# NOT reachable from inside the container. So we bypass any inherited *_proxy and
# use domestic mirrors (reachable directly) for both apt and pip.

# System libs OpenCV/IOPaint need at runtime (libGL + glib).
RUN rm -f /etc/apt/sources.list.d/*.list \
    && sed -i 's@http://archive.ubuntu.com@http://mirrors.tuna.tsinghua.edu.cn@g; s@http://security.ubuntu.com@http://mirrors.tuna.tsinghua.edu.cn@g' /etc/apt/sources.list \
    && env -u http_proxy -u https_proxy -u HTTP_PROXY -u HTTPS_PROXY apt-get update \
    && env -u http_proxy -u https_proxy -u HTTP_PROXY -u HTTPS_PROXY apt-get install -y --no-install-recommends libgl1 libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

# Install IOPaint via a domestic PyPI mirror, bypassing the host proxy.
RUN env -u http_proxy -u https_proxy -u HTTP_PROXY -u HTTPS_PROXY \
    pip install --no-cache-dir -i https://pypi.tuna.tsinghua.edu.cn/simple iopaint==1.6.0

# Weights are provided via a mounted volume at /root/.cache/torch — no GitHub
# download needed at runtime (see docker-compose.iopaint.yml).
EXPOSE 8080

# host 0.0.0.0 so the published port is reachable from the host.
ENTRYPOINT ["iopaint", "start", \
    "--model=lama", \
    "--enable-realesrgan", \
    "--realesrgan-model", "realesr-general-x4v3", \
    "--realesrgan-device", "cuda", \
    "--device=cuda", \
    "--host=0.0.0.0", \
    "--port=8080"]
