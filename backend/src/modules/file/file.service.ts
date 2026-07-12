import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { v4 as uuid } from 'uuid';
import * as fs from 'fs/promises';
import * as path from 'path';

@Injectable()
export class FileService {
  private readonly logger = new Logger(FileService.name);
  private readonly uploadDir: string;
  private readonly baseUrl: string;

  constructor(private config: ConfigService) {
    this.uploadDir = config.get<string>(
      'FILE_UPLOAD_DIR',
      path.resolve(process.cwd(), 'uploads'),
    );
    const port = config.get<string>('PORT', '4000');
    this.baseUrl = config.get<string>(
      'FILE_BASE_URL',
      `http://localhost:${port}`,
    );
    void this.ensureDir(this.uploadDir);
    this.logger.log(`File storage: local disk (${this.uploadDir})`);
  }

  private async ensureDir(dir: string) {
    try {
      await fs.mkdir(dir, { recursive: true });
    } catch {}
  }

  async upload(
    file: Buffer,
    originalName: string,
    folder: string,
    contentType?: string,
  ): Promise<string> {
    void contentType;
    const ext = originalName.split('.').pop() || 'bin';
    const key = `${folder}/${uuid()}.${ext}`;

    const filePath = path.join(this.uploadDir, key);
    await this.ensureDir(path.dirname(filePath));
    await fs.writeFile(filePath, file);
    this.logger.log(`Uploaded file: ${key} (${file.length} bytes)`);

    return key;
  }

  async getSignedUrl(key: string, _expiresIn = 3600): Promise<string> {
    void _expiresIn;
    return this.getPublicUrl(key);
  }

  async getUploadSignedUrl(
    folder: string,
    filename: string,
    contentType: string,
  ): Promise<{ uploadUrl: string; key: string }> {
    void contentType;
    const ext = filename.split('.').pop() || 'bin';
    const key = `${folder}/${uuid()}.${ext}`;
    return {
      uploadUrl: `${this.baseUrl}/api/files/upload?folder=${folder}`,
      key,
    };
  }

  async delete(key: string): Promise<void> {
    const filePath = path.join(this.uploadDir, key);
    try {
      await fs.unlink(filePath);
      this.logger.log(`Deleted file: ${key}`);
    } catch (err) {
      this.logger.warn(`Delete failed for ${key}: ${err.message}`);
    }
  }

  getPublicUrl(key: string): string {
    return `${this.baseUrl}/api/files/static/${key}`;
  }

  getLocalPath(key: string): string {
    return path.join(this.uploadDir, key);
  }

  async downloadAndSave(remoteUrl: string, folder: string): Promise<string> {
    if (
      !remoteUrl ||
      remoteUrl.includes('localhost') ||
      remoteUrl.includes('/api/files/static/')
    ) {
      return remoteUrl;
    }
    try {
      const res = await fetch(remoteUrl);
      if (!res.ok) {
        this.logger.warn(`Download failed (${res.status}): ${remoteUrl}`);
        return remoteUrl;
      }
      const buffer = Buffer.from(await res.arrayBuffer());
      const urlPath = new URL(remoteUrl).pathname;
      const ext = urlPath.split('.').pop()?.split('?')[0] || 'png';
      const key = await this.upload(buffer, `generated.${ext}`, folder);
      this.logger.log(`Localized: ${remoteUrl.slice(0, 60)}... → ${key}`);
      return this.getPublicUrl(key);
    } catch (err) {
      this.logger.warn(`Download error for ${remoteUrl}: ${err.message}`);
      return remoteUrl;
    }
  }
}
