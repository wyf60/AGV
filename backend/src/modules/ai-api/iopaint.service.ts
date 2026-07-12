import { Injectable, Logger, HttpException, HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import sharp from 'sharp';
import { FileService } from '../file/file.service';

/**
 * Adapter for a local IOPaint (formerly Lama Cleaner) sidecar service.
 *
 * IOPaint bundles real models behind a simple HTTP API:
 *   - LaMa inpainting (object erase)        → POST /api/v1/inpaint
 *   - RealESRGAN super-resolution (plugin)  → POST /api/v1/run_plugin_gen_image
 *   - rembg background removal (plugin)     → POST /api/v1/run_plugin_gen_image
 *
 * Enable with env IOPAINT_URL (e.g. http://127.0.0.1:8080). When unset, callers
 * receive a clear "not configured" error and can fall back to other paths.
 *
 * Start the sidecar (GPU recommended):
 *   iopaint start --model=lama --enable-realesrgan \
 *     --realesrgan-model realesr-general-x4v3 --device=cuda --port=8080
 */
@Injectable()
export class IopaintService {
  private readonly logger = new Logger(IopaintService.name);
  private readonly baseUrl: string;
  private readonly timeoutMs = 120_000;

  constructor(
    private readonly config: ConfigService,
    private readonly fileService: FileService,
  ) {
    this.baseUrl = (config.get('IOPAINT_URL', '') || '').replace(/\/$/, '');
    this.logger.log(
      this.baseUrl ? `IOPaint sidecar configured (${this.baseUrl})` : 'IOPaint sidecar disabled (IOPAINT_URL unset)',
    );
  }

  isConfigured(): boolean {
    return !!this.baseUrl;
  }

  private ensureConfigured() {
    if (!this.baseUrl) {
      throw new HttpException(
        '本地 AI 图像服务未启用（请设置 IOPAINT_URL 并启动 IOPaint）',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }

  /** Fetch a (possibly remote) image and return its raw base64 (no data: prefix). */
  private async fetchBase64(url: string): Promise<string> {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      return buf.toString('base64');
    } catch (err: any) {
      throw new HttpException(`无法读取原图：${err?.message || url}`, HttpStatus.BAD_GATEWAY);
    }
  }

  private stripDataUrl(b64: string): string {
    const i = b64.indexOf('base64,');
    return i >= 0 ? b64.slice(i + 'base64,'.length) : b64;
  }

  /** POST JSON and decode an image response (binary PNG, or JSON {image:base64}). */
  private async postForImage(path: string, body: Record<string, any>): Promise<Buffer> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (err: any) {
      clearTimeout(timer);
      if (err?.name === 'AbortError') {
        throw new HttpException('本地图像服务处理超时', HttpStatus.GATEWAY_TIMEOUT);
      }
      throw new HttpException('无法连接本地图像服务（IOPaint 是否在运行？）', HttpStatus.BAD_GATEWAY);
    }
    clearTimeout(timer);

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      this.logger.error(`IOPaint ${path} failed: ${res.status} ${text.slice(0, 160)}`);
      throw new HttpException(
        `本地图像服务返回错误 (${res.status})：${text.slice(0, 120) || '未知错误'}`,
        res.status >= 400 && res.status < 600 ? res.status : HttpStatus.BAD_GATEWAY,
      );
    }

    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const json: any = await res.json();
      const b64 = json?.image || json?.result || json?.data;
      if (!b64) throw new HttpException('本地图像服务未返回图像', HttpStatus.BAD_GATEWAY);
      return Buffer.from(this.stripDataUrl(String(b64)), 'base64');
    }
    return Buffer.from(await res.arrayBuffer());
  }

  private async save(buf: Buffer, tag: string): Promise<string> {
    const key = await this.fileService.upload(buf, `${tag}.png`, 'canvas', 'image/png');
    return this.fileService.getPublicUrl(key);
  }

  /**
   * LaMa inpainting. `maskBase64` is a PNG where WHITE marks the region to erase
   * (black elsewhere), matching the source image dimensions.
   */
  async inpaint(imageUrl: string, maskBase64: string): Promise<string> {
    this.ensureConfigured();
    if (!imageUrl) throw new HttpException('缺少原图地址', HttpStatus.BAD_REQUEST);
    if (!maskBase64) throw new HttpException('缺少擦除蒙版', HttpStatus.BAD_REQUEST);

    const image = await this.fetchBase64(imageUrl);
    const mask = this.stripDataUrl(maskBase64);
    const out = await this.postForImage('/api/v1/inpaint', {
      image,
      mask,
      // Sensible LaMa defaults; IOPaint ignores unknown fields gracefully.
      ldm_steps: 25,
      hd_strategy: 'Crop',
      hd_strategy_crop_trigger_size: 800,
      hd_strategy_crop_margin: 128,
    });
    return this.save(out, 'erase');
  }

  /** RealESRGAN super-resolution (requires the plugin enabled at startup). */
  async superResolve(imageUrl: string, scale = 2): Promise<string> {
    this.ensureConfigured();
    if (!imageUrl) throw new HttpException('缺少原图地址', HttpStatus.BAD_REQUEST);
    const image = await this.fetchBase64(imageUrl);
    const out = await this.postForImage('/api/v1/run_plugin_gen_image', {
      name: 'RealESRGAN',
      image,
      scale: Math.min(Math.max(scale, 2), 4),
    });
    return this.save(out, 'hd');
  }

  /**
   * rembg background removal → transparent PNG. Runs fully locally, so it works
   * with localhost / data: image sources (unlike the conan platform which needs
   * a public URL). Requires the plugin enabled at startup:
   *   iopaint start --model=lama --enable-remove-bg --remove-bg-model briaai/RMBG-1.4 ...
   */
  async removeBackground(imageUrl: string): Promise<string> {
    this.ensureConfigured();
    if (!imageUrl) throw new HttpException('缺少原图地址', HttpStatus.BAD_REQUEST);
    const image = await this.fetchBase64(imageUrl);
    const out = await this.postForImage('/api/v1/run_plugin_gen_image', {
      name: 'RemoveBG',
      image,
    });
    return this.save(out, 'cutout');
  }

  /**
   * Interactive cutout: the user clicks the subject and SAM (IOPaint's
   * InteractiveSeg plugin) segments it. We then use that mask as the alpha
   * channel to produce a transparent PNG of just the chosen object.
   *
   * `clicks` are `[x, y, isPositive]` in ORIGINAL image pixels (isPositive: 1 to
   * include, 0 to exclude). Requires the plugin enabled at startup:
   *   iopaint start ... --enable-interactive-seg --interactive-seg-model sam_hq_vit_b
   */
  async interactiveCutout(imageUrl: string, clicks: [number, number, number][]): Promise<string> {
    this.ensureConfigured();
    if (!imageUrl) throw new HttpException('缺少原图地址', HttpStatus.BAD_REQUEST);
    if (!Array.isArray(clicks) || clicks.length === 0) {
      throw new HttpException('请先在图片上点选要抠出的主体', HttpStatus.BAD_REQUEST);
    }

    const image = await this.fetchBase64(imageUrl);
    // SAM segmentation → IOPaint returns a highlight overlay (the chosen subject
    // rendered bright on a black background), not a clean 0/255 mask.
    const maskBuf = await this.postForImage('/api/v1/run_plugin_gen_mask', {
      name: 'InteractiveSeg',
      image,
      clicks,
    });

    const origBuf = Buffer.from(image, 'base64');
    const meta = await sharp(origBuf).metadata();
    const W = meta.width ?? 0;
    const H = meta.height ?? 0;
    if (!W || !H) throw new HttpException('无法解析原图尺寸', HttpStatus.BAD_GATEWAY);

    // Selection = luminance of the overlay, resized to the original. Subject is
    // bright (~195+), background is 0, so binarize to a crisp alpha.
    const sel = await sharp(maskBuf)
      .resize(W, H, { fit: 'fill' })
      .greyscale()
      .extractChannel(0)
      .raw()
      .toBuffer();

    // Original as packed RGB (force 3 channels so the interleave below is valid
    // regardless of the source colourspace / alpha).
    const rgb = await sharp(origBuf)
      .removeAlpha()
      .toColourspace('srgb')
      .raw()
      .toBuffer();

    // Manually interleave RGB + alpha into an RGBA buffer. NOTE: sharp's
    // joinChannel(rawAlpha) onto an encoded base silently drops the alpha on
    // PNG encode in this version, producing a fully-opaque result — so we build
    // the RGBA pixels ourselves to guarantee a real transparent cutout.
    const rgba = Buffer.alloc(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      rgba[i * 4] = rgb[i * 3];
      rgba[i * 4 + 1] = rgb[i * 3 + 1];
      rgba[i * 4 + 2] = rgb[i * 3 + 2];
      rgba[i * 4 + 3] = sel[i] > 60 ? 255 : 0;
    }

    const out = await sharp(rgba, { raw: { width: W, height: H, channels: 4 } })
      .png()
      .toBuffer();

    return this.save(out, 'cutout');
  }

  /**
   * Preview overlay for the interactive cutout: runs the same SAM segmentation
   * but, instead of cutting the subject out, returns a transparent PNG that
   * tints the selected region (translucent fill + a bright edge) so the UI can
   * lay it directly over the source image and show exactly what will be kept.
   *
   * Returns a `data:image/png;base64,...` URL (no file is persisted — previews
   * are spammy and short-lived).
   */
  async segmentPreview(imageUrl: string, clicks: [number, number, number][]): Promise<string> {
    this.ensureConfigured();
    if (!imageUrl) throw new HttpException('缺少原图地址', HttpStatus.BAD_REQUEST);
    if (!Array.isArray(clicks) || clicks.length === 0) {
      throw new HttpException('请先在图片上点选要抠出的主体', HttpStatus.BAD_REQUEST);
    }

    const image = await this.fetchBase64(imageUrl);
    const maskBuf = await this.postForImage('/api/v1/run_plugin_gen_mask', {
      name: 'InteractiveSeg',
      image,
      clicks,
    });

    const origBuf = Buffer.from(image, 'base64');
    const meta = await sharp(origBuf).metadata();
    const W = meta.width ?? 0;
    const H = meta.height ?? 0;
    if (!W || !H) throw new HttpException('无法解析原图尺寸', HttpStatus.BAD_GATEWAY);

    const sel = await sharp(maskBuf)
      .resize(W, H, { fit: 'fill' })
      .greyscale()
      .extractChannel(0)
      .raw()
      .toBuffer();

    const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && sel[y * W + x] > 60;
    // Edge thickness scales a little with image size so it stays visible after
    // the browser downscales the preview to fit the modal.
    const r = Math.max(1, Math.round(Math.min(W, H) / 400));

    const overlay = Buffer.alloc(W * H * 4);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (!inside(x, y)) continue;
        const i = (y * W + x) * 4;
        // Edge if any pixel within radius r is outside the selection.
        let edge = false;
        for (let dy = -r; dy <= r && !edge; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            if (!inside(x + dx, y + dy)) { edge = true; break; }
          }
        }
        if (edge) {
          overlay[i] = 52; overlay[i + 1] = 211; overlay[i + 2] = 153; overlay[i + 3] = 255; // emerald-400 solid
        } else {
          overlay[i] = 16; overlay[i + 1] = 185; overlay[i + 2] = 129; overlay[i + 3] = 90; // emerald-500 translucent
        }
      }
    }

    const png = await sharp(overlay, { raw: { width: W, height: H, channels: 4 } })
      .png()
      .toBuffer();

    return `data:image/png;base64,${png.toString('base64')}`;
  }
}
