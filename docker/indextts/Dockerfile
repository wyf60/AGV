# Optional IndexTTS sidecar.
#
# The actual IndexTTS application is mounted from ./index-tts at runtime because
# that directory is large and machine-provisioned. Enable with:
#   docker compose -f docker-compose.sidecars.yml --profile indextts up -d
FROM docker.m.daocloud.io/pytorch/pytorch:2.5.1-cuda12.1-cudnn9-runtime

WORKDIR /app

RUN rm -f /etc/apt/sources.list.d/*.list \
    && sed -i 's@http://archive.ubuntu.com@http://mirrors.tuna.tsinghua.edu.cn@g; s@http://security.ubuntu.com@http://mirrors.tuna.tsinghua.edu.cn@g' /etc/apt/sources.list \
    && env -u http_proxy -u https_proxy -u HTTP_PROXY -u HTTPS_PROXY apt-get update \
    && env -u http_proxy -u https_proxy -u HTTP_PROXY -u HTTPS_PROXY apt-get install -y --no-install-recommends ffmpeg libsndfile1 git \
    && rm -rf /var/lib/apt/lists/*

RUN env -u http_proxy -u https_proxy -u HTTP_PROXY -u HTTPS_PROXY \
    pip install --no-cache-dir -i https://pypi.tuna.tsinghua.edu.cn/simple \
      fastapi \
      "uvicorn[standard]" \
      python-multipart

EXPOSE 8501

CMD ["python", "server.py"]
