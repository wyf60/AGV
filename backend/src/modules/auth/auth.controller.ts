import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthService } from './auth.service';
import { OptionalJwtGuard } from './jwt-auth.guard';

@Controller('api/auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly config: ConfigService,
  ) {}

  private get authMode(): 'dev' | 'local' {
    const mode = this.config.get<string>('AUTH_MODE', 'local');
    return mode === 'dev' ? 'dev' : 'local';
  }

  @Get('config')
  async getAuthConfig() {
    return {
      authMode: this.authMode,
      initializationRequired:
        this.authMode === 'local' &&
        (await this.authService.needsInitialAdmin()),
    };
  }

  @Post('setup')
  async setupInitialAdmin(
    @Body() body: { phone: string; password: string; nickname?: string },
  ) {
    if (this.authMode !== 'local') {
      return { error: '开发模式不需要初始化管理员' };
    }
    return this.authService.setupInitialAdmin(
      body.phone,
      body.password,
      body.nickname,
    );
  }

  @Post('dev-login')
  async devLogin() {
    if (this.authMode !== 'dev') {
      return { error: 'Automatic login is disabled in local-account mode' };
    }
    return this.authService.getOrCreateDevUser();
  }

  @Post('register')
  async register(
    @Body()
    body: {
      email?: string;
      phone?: string;
      password: string;
      nickname?: string;
    },
  ) {
    if (this.authMode !== 'local') {
      return { error: '开发模式不开放注册' };
    }
    return this.authService.register(
      body.email || '',
      body.password,
      body.nickname,
      body.phone,
    );
  }

  @Post('login')
  async login(@Body() body: { emailOrPhone: string; password: string }) {
    return this.authService.login(body.emailOrPhone, body.password);
  }

  @UseGuards(OptionalJwtGuard)
  @Get('profile')
  async getProfile(@Req() req: any) {
    if (req.user?.userId) {
      return this.authService.getProfile(req.user.userId);
    }
    if (this.authMode === 'dev') {
      const { user } = await this.authService.getOrCreateDevUser();
      return user;
    }
    return { error: 'Unauthorized' };
  }

  @UseGuards(OptionalJwtGuard)
  @Get('credits')
  async getCredits(@Req() req: any) {
    if (req.user?.userId) {
      const profile = await this.authService.getProfile(req.user.userId);
      return { credits: profile.credits, membership: profile.membership };
    }
    if (this.authMode === 'dev') {
      return { credits: 999999, membership: 'pro' };
    }

    return { error: 'Unauthorized' };
  }
}
