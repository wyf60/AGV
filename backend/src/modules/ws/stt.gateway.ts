import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayDisconnect,
  SubscribeMessage,
  ConnectedSocket,
  MessageBody,
} from '@nestjs/websockets';
import { Logger } from '@nestjs/common';
import { Server, Socket } from 'socket.io';

interface SttSession {
  chunks: Buffer[];
  totalSize: number;
  transcribing: boolean;
  pendingTranscribe: ReturnType<typeof setTimeout> | null;
  lastTranscript: string;
  lastTranscribedSize: number;
  stopped: boolean;
}

@WebSocketGateway({
  cors: {
    origin: ['http://localhost:3000', 'http://localhost:3001'],
    credentials: true,
  },
  namespace: '/pipeline',
})
export class SttGateway implements OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(SttGateway.name);
  private readonly sessions = new Map<string, SttSession>();
  private readonly whisperUrl = process.env.WHISPER_URL || '';

  handleDisconnect(client: Socket) {
    this.cleanupSession(client.id);
  }

  @SubscribeMessage('stt:start')
  handleSttStart(@ConnectedSocket() client: Socket) {
    if (!this.whisperUrl) {
      client.emit('stt:error', { message: '本地 Whisper 服务未启用' });
      return;
    }
    this.cleanupSession(client.id);
    this.sessions.set(client.id, {
      chunks: [],
      totalSize: 0,
      transcribing: false,
      pendingTranscribe: null,
      lastTranscript: '',
      lastTranscribedSize: 0,
      stopped: false,
    });
    this.logger.log(`[STT] Session started: ${client.id}`);
  }

  @SubscribeMessage('stt:chunk')
  handleSttChunk(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: Buffer,
  ) {
    const session = this.sessions.get(client.id);
    if (!session || session.stopped) return;

    const chunk = Buffer.isBuffer(data) ? data : Buffer.from(data as any);
    session.chunks.push(chunk);
    session.totalSize += chunk.length;

    // Schedule transcription if not already running
    if (!session.transcribing && !session.pendingTranscribe) {
      session.pendingTranscribe = setTimeout(() => {
        session.pendingTranscribe = null;
        this.transcribeLoop(client);
      }, 300);
    }
  }

  @SubscribeMessage('stt:stop')
  async handleSttStop(@ConnectedSocket() client: Socket) {
    const session = this.sessions.get(client.id);
    if (!session) return;

    session.stopped = true;
    if (session.pendingTranscribe) {
      clearTimeout(session.pendingTranscribe);
      session.pendingTranscribe = null;
    }

    this.logger.log(
      `[STT] Session stop: ${client.id}, totalSize=${session.totalSize}`,
    );

    if (session.totalSize > 0) {
      // Wait for in-flight transcription
      if (session.transcribing) {
        await new Promise<void>((resolve) => {
          const check = setInterval(() => {
            if (!session.transcribing) {
              clearInterval(check);
              resolve();
            }
          }, 50);
        });
      }

      // Do one final transcription with all accumulated data
      if (session.totalSize > session.lastTranscribedSize) {
        try {
          const text = await this.doTranscribe(session);
          if (text) {
            session.lastTranscript = text;
          }
        } catch (err: any) {
          this.logger.warn(`[STT] Final transcribe failed: ${err.message}`);
          if (!session.lastTranscript) {
            client.emit('stt:error', {
              message: err.message || '语音识别失败',
            });
            this.cleanupSession(client.id);
            return;
          }
        }
      }

      client.emit('stt:final', { text: session.lastTranscript });
    } else {
      client.emit('stt:final', { text: '' });
    }

    this.cleanupSession(client.id);
  }

  private async transcribeLoop(client: Socket) {
    const session = this.sessions.get(client.id);
    if (!session || session.transcribing || session.stopped) return;

    session.transcribing = true;
    try {
      while (!session.stopped) {
        const currentSize = session.totalSize;
        if (currentSize <= session.lastTranscribedSize) break;

        const text = await this.doTranscribe(session);
        session.lastTranscribedSize = currentSize;

        if (text && text !== session.lastTranscript) {
          session.lastTranscript = text;
          client.emit('stt:partial', { text });
          this.logger.debug(`[STT] Partial: "${text.slice(0, 40)}..."`);
        }

        // If new data arrived during transcription, loop again after short pause
        if (session.totalSize > currentSize && !session.stopped) {
          await new Promise((r) => setTimeout(r, 200));
          continue;
        }
        break;
      }
    } catch (err: any) {
      this.logger.warn(`[STT] Transcribe error: ${err.message}`);
    } finally {
      session.transcribing = false;
      // If more data arrived and not stopped, schedule another round
      if (!session.stopped && session.totalSize > session.lastTranscribedSize) {
        session.pendingTranscribe = setTimeout(() => {
          session.pendingTranscribe = null;
          this.transcribeLoop(client);
        }, 300);
      }
    }
  }

  private async doTranscribe(session: SttSession): Promise<string> {
    const fullAudio = Buffer.concat(session.chunks);

    const formData = new FormData();
    const arrayBuf = fullAudio.buffer.slice(
      fullAudio.byteOffset,
      fullAudio.byteOffset + fullAudio.byteLength,
    ) as ArrayBuffer;
    const blob = new Blob([arrayBuf], { type: 'audio/webm' });
    formData.append('file', blob, 'recording.webm');
    formData.append('language', 'zh');

    const resp = await fetch(`${this.whisperUrl}/v1/audio/transcriptions`, {
      method: 'POST',
      body: formData,
      signal: AbortSignal.timeout(30000),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`Whisper HTTP ${resp.status}: ${errText.slice(0, 200)}`);
    }

    const data = await resp.json();
    return data.text || '';
  }

  private cleanupSession(clientId: string) {
    const session = this.sessions.get(clientId);
    if (session) {
      if (session.pendingTranscribe) {
        clearTimeout(session.pendingTranscribe);
      }
      this.sessions.delete(clientId);
    }
  }
}
