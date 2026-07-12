import {
  Controller,
  Post,
  Get,
  Query,
  Param,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
  BadRequestException,
  NotFoundException,
  UseGuards,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import { FileService } from './file.service';
import * as fs from 'fs/promises';
import * as path from 'path';
import { OptionalJwtGuard } from '../auth/jwt-auth.guard';

@Controller('api/files')
export class FileController {
  constructor(
    private readonly fileService: FileService,
    private readonly config: ConfigService,
  ) {}

  @Post('upload')
  @UseGuards(OptionalJwtGuard)
  // Hard multer ceiling (1GB); the per-type business limit below produces a
  // friendlier error well before this is reached.
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 1024 * 1024 * 1024 } }),
  )
  async upload(
    @UploadedFile() file: Express.Multer.File,
    @Query('folder') folder: string,
  ) {
    if (!file) throw new BadRequestException('请选择文件');

    // Tiered size limits (configurable via env): images are small, videos large.
    const isVideo = (file.mimetype || '').startsWith('video/');
    const maxMb = isVideo
      ? Number(this.config.get('MAX_VIDEO_UPLOAD_MB', 500))
      : Number(this.config.get('MAX_IMAGE_UPLOAD_MB', 30));
    const maxSize = maxMb * 1024 * 1024;
    if (file.size > maxSize) {
      const actualMb = (file.size / 1024 / 1024).toFixed(1);
      throw new BadRequestException(
        `文件大小不能超过 ${maxMb}MB（当前 ${actualMb}MB）`,
      );
    }

    const key = await this.fileService.upload(
      file.buffer,
      file.originalname,
      folder || 'uploads',
      file.mimetype,
    );

    const url = this.fileService.getPublicUrl(key);
    return { key, url, originalName: file.originalname, size: file.size };
  }

  @Get('static/*key')
  async serveFile(@Param('key') key: string, @Res() res: any) {
    const normalizedKey = key?.includes(',') ? key.replace(/,/g, '/') : key;
    return this.sendFile(normalizedKey, res);
  }

  private async sendFile(key: string, res: any) {
    if (!key) return res.status(404).json({ message: '文件不存在' });

    const filePath = this.fileService.getLocalPath(key);
    try {
      await fs.access(filePath);
    } catch {
      return res.status(404).json({ message: '文件不存在' });
    }

    const ext = path.extname(filePath).toLowerCase();
    const mimeMap: Record<string, string> = {
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
      '.gif': 'image/gif',
      '.webp': 'image/webp',
      '.svg': 'image/svg+xml',
      '.mp4': 'video/mp4',
      '.webm': 'video/webm',
      '.mp3': 'audio/mpeg',
      '.wav': 'audio/wav',
      '.pdf': 'application/pdf',
      '.json': 'application/json',
    };
    const contentType = mimeMap[ext] || 'application/octet-stream';

    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('Access-Control-Allow-Origin', '*');

    const data = await fs.readFile(filePath);
    return res.send(data);
  }

  @Get('presigned-upload')
  @UseGuards(OptionalJwtGuard)
  async getPresignedUpload(
    @Query('folder') folder: string,
    @Query('filename') filename: string,
    @Query('contentType') contentType: string,
  ) {
    if (!filename || !contentType) {
      throw new BadRequestException('缺少filename或contentType参数');
    }
    return this.fileService.getUploadSignedUrl(
      folder || 'uploads',
      filename,
      contentType,
    );
  }

  @Get('presigned-download')
  @UseGuards(OptionalJwtGuard)
  async getPresignedDownload(@Query('key') key: string) {
    if (!key) throw new BadRequestException('缺少key参数');
    const url = await this.fileService.getSignedUrl(key);
    return { url };
  }

  @Get('proxy')
  @UseGuards(OptionalJwtGuard)
  async proxyImage(@Query('url') url: string, @Res() res: any) {
    if (!url) throw new BadRequestException('缺少url参数');
    try {
      const response = await fetch(url);
      if (!response.ok) {
        return res.status(response.status).json({ message: '代理请求失败' });
      }
      const contentType = response.headers.get('content-type') || 'image/png';
      const buffer = Buffer.from(await response.arrayBuffer());
      res.setHeader('Content-Type', contentType);
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.send(buffer);
    } catch (err) {
      return res.status(500).json({ message: '代理请求失败' });
    }
  }
}
