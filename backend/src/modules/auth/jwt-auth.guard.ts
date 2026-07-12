import {
  Injectable,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ConfigService } from '@nestjs/config';

/**
 * Strict JWT guard — rejects requests without a valid token.
 */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {}

/**
 * Optional JWT guard — if a valid Bearer token is present the user is
 * attached to `req.user`; otherwise falls back to `req.user = undefined`
 * so the controller can decide what to do (e.g. use a dev user).
 */
@Injectable()
export class OptionalJwtGuard extends AuthGuard('jwt') {
  constructor(private readonly config: ConfigService) {
    super();
  }

  private get isDevMode() {
    return this.config.get<string>('AUTH_MODE', 'local') === 'dev';
  }

  handleRequest(err: any, user: any) {
    if (!this.isDevMode && (err || !user)) {
      throw err || new UnauthorizedException('请先登录');
    }
    return user || undefined;
  }

  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest();
    const authHeader = request.headers?.authorization;
    if (!authHeader) {
      if (this.isDevMode) return true;
      throw new UnauthorizedException('请先登录');
    }
    return super.canActivate(context);
  }
}
