"""Minimal local Whisper ASR server with OpenAI-compatible API.
Supports GPU (CUDA) acceleration for RTX 4090 and similar cards.
"""
import os
import sys
import tempfile
import traceback
from pathlib import Path

# Ensure CUDA 12 DLLs from pip-installed nvidia packages are on PATH
try:
    import nvidia.cublas, nvidia.cudnn
    for pkg in (nvidia.cublas, nvidia.cudnn):
        bin_dir = os.path.join(pkg.__path__[0], "bin")
        if os.path.isdir(bin_dir) and bin_dir not in os.environ.get("PATH", ""):
            os.environ["PATH"] = bin_dir + os.pathsep + os.environ.get("PATH", "")
except ImportError:
    pass

import uvicorn
from fastapi import FastAPI, UploadFile, File, Form
from fastapi.responses import JSONResponse

app = FastAPI(title="Local Whisper Server")

model_instance = None
MODEL_ID = os.environ.get("WHISPER_MODEL", "Systran/faster-whisper-large-v3")
COMPUTE_TYPE = os.environ.get("WHISPER_COMPUTE_TYPE", "float16")
MODEL_LOCAL_DIR = os.environ.get("WHISPER_MODEL_DIR", "")
DEVICE = os.environ.get("WHISPER_DEVICE", "auto")


def detect_device():
    if DEVICE != "auto":
        return DEVICE
    try:
        import ctranslate2
        if ctranslate2.get_cuda_device_count() > 0:
            return "cuda"
    except Exception:
        pass
    return "cpu"


def get_model():
    global model_instance
    if model_instance is None:
        from faster_whisper import WhisperModel
        model_path = MODEL_LOCAL_DIR if MODEL_LOCAL_DIR else MODEL_ID
        device = detect_device()
        compute = COMPUTE_TYPE if device == "cuda" else "int8"
        print(f"Loading model: {model_path}", flush=True)
        print(f"  Device: {device}, Compute type: {compute}", flush=True)
        model_instance = WhisperModel(model_path, device=device, compute_type=compute)
        print("Model loaded successfully.", flush=True)
    return model_instance


def convert_to_wav(input_path: str) -> str:
    """Convert any audio format to WAV using PyAV for maximum compatibility."""
    import av
    import wave
    import struct

    output_path = input_path + ".wav"
    try:
        container = av.open(input_path)
        audio_stream = next(s for s in container.streams if s.type == 'audio')
        resampler = av.AudioResampler(format='s16', layout='mono', rate=16000)

        samples = []
        for frame in container.decode(audio_stream):
            resampled = resampler.resample(frame)
            for r in resampled:
                arr = r.to_ndarray()
                samples.extend(arr.flatten().tolist())

        with wave.open(output_path, 'w') as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(16000)
            wf.writeframes(struct.pack(f'<{len(samples)}h', *samples))

        container.close()
        return output_path
    except Exception as e:
        print(f"  Conversion failed: {e}", flush=True)
        if os.path.exists(output_path):
            os.unlink(output_path)
        return input_path


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/v1/audio/transcriptions")
async def transcribe(
    file: UploadFile = File(...),
    model: str = Form(default=""),
    language: str = Form(default="zh"),
    response_format: str = Form(default="json"),
):
    filename = file.filename or "audio.webm"
    suffix = Path(filename).suffix or ".webm"
    content = await file.read()

    print(f"  Received: {filename} ({len(content)} bytes, suffix={suffix})", flush=True)

    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp.write(content)
        tmp_path = tmp.name

    wav_path = None
    try:
        whisper_model = get_model()

        audio_path = tmp_path
        if suffix.lower() in ('.webm', '.ogg', '.opus', '.m4a', '.mp4'):
            print(f"  Converting {suffix} to WAV...", flush=True)
            wav_path = convert_to_wav(tmp_path)
            if wav_path != tmp_path:
                audio_path = wav_path
                print(f"  Converted to WAV: {os.path.getsize(wav_path)} bytes", flush=True)

        segments, info = whisper_model.transcribe(
            audio_path,
            language=language if language else None,
            beam_size=5,
            vad_filter=True,
        )
        text = "".join(seg.text for seg in segments)
        print(f"  Result: \"{text.strip()[:80]}\"", flush=True)
        return JSONResponse({"text": text.strip()})
    except Exception as e:
        error_msg = f"{type(e).__name__}: {e}"
        print(f"  ERROR: {error_msg}", flush=True)
        traceback.print_exc(file=sys.stdout)
        sys.stdout.flush()
        return JSONResponse({"error": error_msg}, status_code=500)
    finally:
        if os.path.exists(tmp_path):
            os.unlink(tmp_path)
        if wav_path and wav_path != tmp_path and os.path.exists(wav_path):
            os.unlink(wav_path)


if __name__ == "__main__":
    port = int(os.environ.get("WHISPER_PORT", "8500"))
    get_model()
    uvicorn.run(app, host="0.0.0.0", port=port)
