# Local Whisper STT sidecar.
#
# Uses the same CUDA-enabled PyTorch runtime family as IOPaint so faster-whisper
# can use GPU when Docker is started with NVIDIA container runtime.
FROM docker.m.daocloud.io/pytorch/pytorch:2.5.1-cuda12.1-cudnn9-runtime

WORKDIR /app

RUN rm -f /etc/apt/sources.list.d/*.list \
    && sed -i 's@http://archive.ubuntu.com@http://mirrors.tuna.tsinghua.edu.cn@g; s@http://security.ubuntu.com@http://mirrors.tuna.tsinghua.edu.cn@g' /etc/apt/sources.list \
    && env -u http_proxy -u https_proxy -u HTTP_PROXY -u HTTPS_PROXY apt-get update \
    && env -u http_proxy -u https_proxy -u HTTP_PROXY -u HTTPS_PROXY apt-get install -y --no-install-recommends ffmpeg libsndfile1 \
    && rm -rf /var/lib/apt/lists/*

RUN env -u http_proxy -u https_proxy -u HTTP_PROXY -u HTTPS_PROXY \
    pip install --no-cache-dir -i https://pypi.tuna.tsinghua.edu.cn/simple \
      fastapi \
      "uvicorn[standard]" \
      python-multipart \
      faster-whisper \
      av

COPY whisper-server.py /app/whisper-server.py

EXPOSE 8500

CMD ["python", "whisper-server.py"]
