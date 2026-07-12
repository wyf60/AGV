import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { User, MembershipLevel } from '../../entities/user.entity';

const DEV_EMAIL = 'dev@agv.local';

export interface AuthPayload {
  sub: string;
  email: string;
}

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly jwtService: JwtService,
  ) {}

  async register(
    email: string,
    password: string,
    nickname?: string,
    phone?: string,
  ) {
    if (process.env.ALLOW_SELF_REGISTRATION !== 'true') {
      throw new ForbiddenException('当前未开放自行注册');
    }
    return this.createUser(email, password, nickname, phone, false);
  }

  async needsInitialAdmin(): Promise<boolean> {
    const count = await this.userRepo
      .createQueryBuilder('user')
      .where('user.isAdmin = :isAdmin', { isAdmin: true })
      .andWhere('(user.email IS NULL OR user.email != :devEmail)', {
        devEmail: DEV_EMAIL,
      })
      .getCount();
    return count === 0;
  }

  async setupInitialAdmin(phone: string, password: string, nickname?: string) {
    if (!(await this.needsInitialAdmin())) {
      throw new ForbiddenException('管理员已经创建，初始化入口已关闭');
    }
    const normalizedPhone = phone?.trim() || '';
    if (!/^1[3-9]\d{9}$/.test(normalizedPhone)) {
      throw new BadRequestException('请输入有效的中国大陆手机号');
    }
    if (!password || password.length < 10) {
      throw new BadRequestException('管理员密码至少需要 10 个字符');
    }

    // Remove the well-known development account before local-account mode is used.
    await this.userRepo.delete({ email: DEV_EMAIL });
    return this.createUser('', password, nickname, normalizedPhone, true);
  }

  private async createUser(
    email: string,
    password: string,
    nickname?: string,
    phone?: string,
    forceAdmin = false,
  ) {
    if (email) {
      const existing = await this.userRepo.findOne({ where: { email } });
      if (existing) {
        throw new ConflictException('该邮箱已被注册');
      }
    }

    if (phone) {
      const existing = await this.userRepo.findOne({ where: { phone } });
      if (existing) {
        throw new ConflictException('该手机号已被注册');
      }
    }

    const adminEmails = (process.env.ADMIN_EMAILS || '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);
    const isAdmin =
      forceAdmin || !!(email && adminEmails.includes(email.toLowerCase()));

    const hashedPassword = await bcrypt.hash(password, 10);
    const user = this.userRepo.create({
      email: email || undefined,
      phone: phone || undefined,
      password: hashedPassword,
      nickname:
        nickname ||
        (phone ? `用户${phone.slice(-4)}` : email?.split('@')[0]) ||
        '新用户',
      credits: 999999,
      membership: MembershipLevel.PRO,
      isAdmin,
    });

    const saved = await this.userRepo.save(user);
    return this.generateToken(saved);
  }

  async login(emailOrPhone: string, password: string) {
    const isPhone = /^\d{11}$/.test(emailOrPhone);
    const user = await this.userRepo.findOne({
      where: isPhone ? { phone: emailOrPhone } : { email: emailOrPhone },
    });
    if (!user) {
      throw new UnauthorizedException('账号或密码错误');
    }
    if (process.env.AUTH_MODE !== 'dev' && user.email === DEV_EMAIL) {
      throw new UnauthorizedException('开发账号已禁用，请创建本地管理员');
    }

    const isValid = await bcrypt.compare(password, user.password);
    if (!isValid) {
      throw new UnauthorizedException('账号或密码错误');
    }

    return this.generateToken(user);
  }

  async getProfile(userId: string) {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user) throw new UnauthorizedException();
    return this.toPublicUser(user);
  }

  async deductCredits(userId: string, amount: number): Promise<boolean> {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user) return false;
    if (user.isAdmin) return true;
    if (user.credits < amount) return false;

    user.credits -= amount;
    user.totalCreditsUsed += amount;
    await this.userRepo.save(user);
    return true;
  }

  async addCredits(userId: string, amount: number): Promise<void> {
    await this.userRepo.increment({ id: userId }, 'credits', amount);
  }

  async upgradeMembership(
    userId: string,
    level: MembershipLevel,
    credits: number,
    expiryDays: number,
  ): Promise<void> {
    const expiry = new Date();
    expiry.setDate(expiry.getDate() + expiryDays);

    await this.userRepo.update(userId, {
      membership: level,
      membershipExpiry: expiry,
      credits: () => `credits + ${credits}`,
    });
  }

  async getOrCreateDevUser() {
    const devEmail = DEV_EMAIL;
    let user = await this.userRepo.findOne({ where: { email: devEmail } });
    if (!user) {
      const hashed = await bcrypt.hash('dev123456', 10);
      user = this.userRepo.create({
        email: devEmail,
        password: hashed,
        nickname: '个人用户',
        credits: 999999,
        membership: MembershipLevel.PRO,
        isAdmin: true,
      });
      user = await this.userRepo.save(user);
    }
    return this.generateToken(user);
  }

  private generateToken(user: User) {
    const payload: AuthPayload = { sub: user.id, email: user.email };
    return {
      accessToken: this.jwtService.sign(payload),
      user: this.toPublicUser(user),
    };
  }

  private toPublicUser(user: User) {
    return {
      id: user.id,
      email: user.email,
      nickname: user.nickname,
      avatar: user.avatar,
      membership: user.membership,
      credits: user.credits,
      isAdmin: user.isAdmin,
    };
  }
}
