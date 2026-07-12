import { Module } from '@nestjs/common';
import { PipelineGateway } from './pipeline.gateway';
import { SttGateway } from './stt.gateway';
import { WsService } from './ws.service';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [AuthModule],
  providers: [PipelineGateway, SttGateway, WsService],
  exports: [WsService],
})
export class WsModule {}
