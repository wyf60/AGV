import { Injectable, Logger } from '@nestjs/common';
import { PipelineGateway } from './pipeline.gateway';

export interface PipelineStageUpdate {
  projectId: string;
  stage: string;
  stageIndex: number;
  totalStages: number;
  status: 'running' | 'done' | 'failed';
  detail?: string;
  progress?: number;
  charsDone?: number;
  charsTotal?: number;
  estimatedSeconds?: number;
}

export interface AssetGenerationUpdate {
  projectId: string;
  assetType: 'character' | 'scene' | 'prop' | 'storyboard' | 'video';
  assetId: string;
  status: 'generating' | 'completed' | 'failed';
  viewMode?: string;
  imageUrl?: string;
  sideImageUrl?: string;
  backImageUrl?: string;
  faceCloseupUrl?: string;
  characterSheetUrl?: string;
  videoUrl?: string;
  errorMessage?: string;
}

export interface AIChatMessage {
  projectId: string;
  role: string;
  name: string;
  content: string;
  timestamp: string;
}

@Injectable()
export class WsService {
  private readonly logger = new Logger(WsService.name);

  constructor(private readonly gateway: PipelineGateway) {}

  sendPipelineProgress(userId: string, update: PipelineStageUpdate) {
    this.gateway.sendToUser(userId, 'pipeline:progress', update);
  }

  sendAssetUpdate(userId: string, update: AssetGenerationUpdate) {
    this.gateway.sendToUser(userId, 'asset:update', update);
  }

  sendNotification(userId: string, message: string, type: 'info' | 'success' | 'error' = 'info') {
    this.gateway.sendToUser(userId, 'notification', { message, type, timestamp: new Date().toISOString() });
  }

  sendScriptUpdated(userId: string, projectId: string) {
    this.gateway.sendToUser(userId, 'script:updated', {
      projectId,
      timestamp: new Date().toISOString(),
    });
  }

  sendPipelineComplete(userId: string, projectId: string) {
    this.gateway.sendToUser(userId, 'pipeline:complete', {
      projectId,
      timestamp: new Date().toISOString(),
    });
  }

  sendAIChatMessage(userId: string, msg: AIChatMessage) {
    this.logger.log(`[ai:chat] -> user:${userId} | ${msg.name}: ${msg.content?.slice(0, 50)}`);
    this.gateway.sendToUser(userId, 'ai:chat', msg);
  }

  sendAIChatDelta(userId: string, data: {
    projectId: string;
    messageId: string;
    role: string;
    name: string;
    delta: string;
    done: boolean;
  }) {
    if (data.done) {
      this.logger.log(`[ai:chat:delta] -> user:${userId} | ${data.name}: DONE (msg=${data.messageId})`);
    }
    this.gateway.sendToUser(userId, 'ai:chat:delta', data);
  }
}
