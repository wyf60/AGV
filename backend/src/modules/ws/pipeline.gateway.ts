import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
} from '@nestjs/websockets';
import { Logger } from '@nestjs/common';
import { Server, Socket } from 'socket.io';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';

const DEV_USER_ID = 'dev-user-00000000';

@WebSocketGateway({
  cors: {
    origin: true,
    credentials: true,
  },
  namespace: '/pipeline',
})
export class PipelineGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(PipelineGateway.name);
  private readonly userSockets = new Map<string, Set<string>>();

  constructor(
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
  ) {}

  handleConnection(client: Socket) {
    let userId = DEV_USER_ID;

    const token =
      (client.handshake.auth as any)?.token ||
      client.handshake.headers?.authorization?.replace('Bearer ', '');
    if (token) {
      try {
        const payload = this.jwtService.verify(token);
        userId = payload.sub || DEV_USER_ID;
      } catch {
        if (this.config.get<string>('AUTH_MODE', 'local') !== 'dev') {
          this.logger.warn(
            `Rejected invalid JWT on WS connect (socket: ${client.id})`,
          );
          client.disconnect(true);
          return;
        }
        this.logger.warn(
          `Invalid JWT on WS connect (socket: ${client.id}), using dev user`,
        );
      }
    } else if (this.config.get<string>('AUTH_MODE', 'local') !== 'dev') {
      this.logger.warn(
        `Rejected unauthenticated WS connect (socket: ${client.id})`,
      );
      client.disconnect(true);
      return;
    }

    (client as any).userId = userId;
    client.join(`user:${userId}`);

    if (!this.userSockets.has(userId)) {
      this.userSockets.set(userId, new Set());
    }
    this.userSockets.get(userId)!.add(client.id);

    this.logger.log(`User ${userId} connected (socket: ${client.id})`);
  }

  handleDisconnect(client: Socket) {
    const userId = (client as any).userId;
    if (userId && this.userSockets.has(userId)) {
      this.userSockets.get(userId)!.delete(client.id);
      if (this.userSockets.get(userId)!.size === 0) {
        this.userSockets.delete(userId);
      }
    }
    this.logger.log(`Client disconnected: ${client.id}`);
  }

  @SubscribeMessage('subscribe:project')
  handleSubscribeProject(client: Socket, projectId: string) {
    client.join(`project:${projectId}`);
    this.logger.log(`Client ${client.id} subscribed to project ${projectId}`);
  }

  @SubscribeMessage('unsubscribe:project')
  handleUnsubscribeProject(client: Socket, projectId: string) {
    client.leave(`project:${projectId}`);
  }

  sendToUser(userId: string, event: string, data: any) {
    this.server.to(`user:${userId}`).emit(event, data);
  }

  sendToProject(projectId: string, event: string, data: any) {
    this.server.to(`project:${projectId}`).emit(event, data);
  }
}
