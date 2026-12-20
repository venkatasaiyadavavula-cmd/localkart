import {
  Injectable,
  BadRequestException,
  UnauthorizedException,
  ServiceUnavailableException,
  ForbiddenException,
  Logger,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';

import { User, UserRole } from '../../core/entities/user.entity';
import { StaffMember } from '../../core/entities/staff-member.entity';
import { RegisterDto } from './dto/register.dto';
import { SendOtpDto, VerifyOtpDto } from './dto/otp.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { WhatsappService } from '../notifications/whatsapp.service';
import { NotificationsService } from '../notifications/notifications.service';
import { sessionVersion, sessionVersionMatches, validAdminPassword, validNewPassword } from '../../core/utils/password-security';
import { ChangePasswordDto } from './dto/change-password.dto';
import { randomInt } from 'crypto';
import { CartService } from '../cart/cart.service';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly jwtService: JwtService,
    private readonly whatsappService: WhatsappService,
    private readonly notificationsService: NotificationsService,
    @Optional() private readonly cartService?: CartService,
  ) {}

  // ✅ Phone normalize — 7032028503 → +917032028503
  private normalizePhone(phone: string): string {
    if (phone.startsWith('+91')) return phone;
    if (phone.startsWith('91') && phone.length === 12) return `+${phone}`;
    return `+91${phone}`;
  }

  async register(registerDto: RegisterDto) {
    const { phone, email, password, name, role } = registerDto;

    const normalizedPhone = this.normalizePhone(phone);

    if (role === UserRole.SELLER) {
      const staffAccount = await this.userRepository.manager.getRepository(StaffMember).findOne({
        where: [{ phone }, { phone: normalizedPhone }],
      });
      if (staffAccount) {
        throw new BadRequestException('User with this phone or email already exists');
      }
      const phoneAccount = await this.userRepository.findOne({ where: { phone: normalizedPhone } });
      if (phoneAccount?.role === UserRole.CUSTOMER) {
        return { conversionRequired: true };
      }
    }

    const existingUser = await this.userRepository.findOne({
      where: [{ phone: normalizedPhone }, ...(email ? [{ email }] : [])],
    });

    if (existingUser) {
      throw new BadRequestException(
        'User with this phone or email already exists',
      );
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const user = this.userRepository.create({
      name,
      phone: normalizedPhone,
      email: email || null,
      password: hashedPassword,
      role: UserRole.CUSTOMER,
      isPhoneVerified: false,
    });

    await this.userRepository.save(user);

    if (user.email) {
      void Promise.resolve().then(() => this.notificationsService.sendWelcomeEmail(user.email, user.name))
        .catch(() => this.logger.warn('Welcome email unavailable'));
    }

    return {
      message: 'Registration successful',
      user: {
        id: user.id,
        name: user.name,
        phone: user.phone,
        email: user.email,
        role: user.role,
      },
    };
  }

  async convertCustomerToSeller(phone: string, password: string, confirmed: boolean) {
    if (confirmed !== true) {
      throw new BadRequestException('Confirmation is required to continue.');
    }

    const normalizedPhone = this.normalizePhone(phone);
    const outcome = await this.userRepository.manager.transaction(async (manager) => {
      const repo = manager.getRepository(User);
      const user = await repo.findOne({
        where: { phone: normalizedPhone },
        lock: { mode: 'pessimistic_write' },
      });

      // A staff phone belongs to the staff credential flow, not an account conversion.
      const staffAccount = await manager.getRepository(StaffMember).findOne({
        where: [{ phone }, { phone: normalizedPhone }],
        lock: { mode: 'pessimistic_write' },
      });
      if (staffAccount || !user || user.role !== UserRole.CUSTOMER) {
        return { kind: 'not-convertible' as const };
      }

      const now = Date.now();
      const lockedUntil = user.loginLockedUntil ? new Date(user.loginLockedUntil).getTime() : 0;
      if (lockedUntil > now) return { kind: 'invalid-credentials' as const };
      if (lockedUntil && lockedUntil <= now) {
        user.failedLoginAttempts = 0;
        user.loginLockedUntil = null;
      }

      const passwordValid = !!user.password && await bcrypt.compare(password, user.password);
      if (!passwordValid || user.isActive === false) {
        user.failedLoginAttempts = (user.failedLoginAttempts ?? 0) + 1;
        if (user.failedLoginAttempts >= 5) {
          user.loginLockedUntil = new Date(now + 15 * 60 * 1000);
          this.logger.warn(`Login account locked userId=${user.id} role=${user.role}`);
        }
        await repo.save(user);
        return { kind: 'invalid-credentials' as const };
      }

      if (!this.cartService) throw new Error('Cart service is unavailable');
      await this.cartService.clearCart(user.id);

      const oldRole = user.role;
      user.role = UserRole.SELLER;
      user.failedLoginAttempts = 0;
      user.loginLockedUntil = null;
      user.sessionVersion = sessionVersion(user.sessionVersion) + 1;
      await repo.save(user);
      return { kind: 'converted' as const, user, oldRole };
    });

    if (outcome.kind === 'not-convertible') {
      throw new BadRequestException('User with this phone or email already exists');
    }
    if (outcome.kind === 'invalid-credentials') {
      throw new UnauthorizedException('Invalid credentials or too many attempts. Try again later.');
    }

    this.logger.log(JSON.stringify({
      event: 'customer_converted_to_seller',
      userId: outcome.user.id,
      oldRole: outcome.oldRole,
      newRole: outcome.user.role,
      at: new Date().toISOString(),
    }));

    return this.login(outcome.user);
  }

  async login(user: User) {
    const tokens = await this.generateTokens(user);
    return {
      ...tokens,
      user: {
        id: user.id,
        name: user.name,
        phone: user.phone,
        email: user.email,
        role: user.role,
        isPhoneVerified: user.isPhoneVerified,
        mustChangePassword: user.mustChangePassword === true,
      },
    };
  }

  async validateUser(phone: string, password: string) {
    const normalizedPhone = this.normalizePhone(phone);
    const failureLimit = (user: User) => user.role === UserRole.ADMIN ? 3 : 5;

    // Lock the row while checking/updating the counter so simultaneous logins cannot
    // lose increments or race a successful reset against a failed attempt.
    const validate = async (repo: Repository<User>) => {
      const user = await repo.findOne({
        where: [{ phone }, { phone: normalizedPhone }],
        lock: { mode: 'pessimistic_write' },
      });
      if (!user) return null;

      const now = Date.now();
      const lockedUntil = user.loginLockedUntil ? new Date(user.loginLockedUntil).getTime() : 0;
      if (lockedUntil > now) return null;
      if (lockedUntil && lockedUntil <= now) {
        user.failedLoginAttempts = 0;
        user.loginLockedUntil = null;
      }

      const passwordValid = !!user.password && await bcrypt.compare(password, user.password);
      if (!passwordValid || user.isActive === false) {
        user.failedLoginAttempts = (user.failedLoginAttempts ?? 0) + 1;
        if (user.failedLoginAttempts >= failureLimit(user)) {
          user.loginLockedUntil = new Date(now + 15 * 60 * 1000);
          this.logger.warn(`Login account locked userId=${user.id} role=${user.role}`);
        }
        await repo.save(user);
        return null;
      }

      user.failedLoginAttempts = 0;
      user.loginLockedUntil = null;
      await repo.save(user);
      return user;
    };

    if (this.userRepository.manager?.transaction) {
      return this.userRepository.manager.transaction((manager) => validate(manager.getRepository(User)));
    }
    return validate(this.userRepository);
  }

  private assertWhatsAppOtp() {
    if (process.env.WHATSAPP_ENABLED !== 'true') {
      throw new ServiceUnavailableException('WhatsApp verification is unavailable. Please sign in with your password or contact LocalKart support.');
    }
  }

  async sendOtp(sendOtpDto: SendOtpDto) {
    this.assertWhatsAppOtp();
    const { phone } = sendOtpDto;
    const normalizedPhone = this.normalizePhone(phone);

    const user = await this.userRepository.findOne({
      where: { phone: normalizedPhone },
    });

    if (!user) {
      throw new BadRequestException('User not found');
    }

    // Generate 6-digit OTP
    const otp = randomInt(100000, 1000000).toString();

    // Save OTP to DB
    await this.userRepository.query(
      `UPDATE users SET "lastOtp" = $1, "lastOtpSentAt" = $2 WHERE phone = $3`,
      [otp, new Date(), normalizedPhone],
    );

    try {
      const sent = await this.whatsappService.sendOtpMessage(normalizedPhone, otp);
      if (!sent) throw new Error('provider unavailable');
    } catch {
      this.logger.warn('WhatsApp verification code could not be sent');
      throw new ServiceUnavailableException('Could not send the verification code. Please try again.');
    }

    return { message: 'OTP sent successfully' };
  }

  async verifyOtp(verifyOtpDto: VerifyOtpDto) {
    this.assertWhatsAppOtp();
    const { phone, otp } = verifyOtpDto;
    const normalizedPhone = this.normalizePhone(phone);

    const users = await this.userRepository.query(
      `SELECT * FROM users WHERE phone = $1`,
      [normalizedPhone],
    );

    if (!users || users.length === 0) {
      throw new BadRequestException('User not found');
    }

    const user = users[0];
    const otpExpiryTime = 5 * 60 * 1000;

    if (
      !user.lastOtpSentAt ||
      Date.now() - new Date(user.lastOtpSentAt).getTime() > otpExpiryTime
    ) {
      throw new BadRequestException('OTP expired. Please request a new one.');
    }

    if (String(user.lastOtp).trim() !== String(otp).trim()) {
      throw new BadRequestException('Invalid OTP');
    }

    await this.userRepository.query(
      `UPDATE users SET "isPhoneVerified" = true, "lastOtp" = null, "lastOtpSentAt" = null WHERE phone = $1`,
      [normalizedPhone],
    );

    const userEntity = await this.userRepository.findOne({
      where: { phone: normalizedPhone },
    });

    if (!userEntity) throw new UnauthorizedException('User not found');

    const tokens = await this.generateTokens(userEntity);

    return {
      ...tokens,
      user: {
        id: user.id,
        name: user.name,
        phone: user.phone,
        email: user.email,
        role: user.role,
        isPhoneVerified: true,
        mustChangePassword: userEntity.mustChangePassword === true,
      },
    };
  }

  async resetPassword(dto: ResetPasswordDto) {
    this.assertWhatsAppOtp();
    const { phone, otp, newPassword } = dto;
    const normalizedPhone = this.normalizePhone(phone);

    const users = await this.userRepository.query(
      `SELECT * FROM users WHERE phone = $1`,
      [normalizedPhone],
    );

    if (!users?.length) {
      throw new BadRequestException('User not found');
    }

    const user = users[0];
    if (user.role === UserRole.ADMIN) throw new ForbiddenException('Administrator passwords cannot be reset here');
    if (user.mustChangePassword === true) {
      throw new BadRequestException('Use your temporary password to sign in and set a new password.');
    }
    const otpExpiryTime = 5 * 60 * 1000;

    if (
      !user.lastOtpSentAt ||
      Date.now() - new Date(user.lastOtpSentAt).getTime() > otpExpiryTime
    ) {
      throw new BadRequestException('OTP expired. Please request a new one.');
    }

    if (String(user.lastOtp).trim() !== String(otp).trim()) {
      throw new BadRequestException('Invalid OTP');
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    const result = await this.userRepository.query(
      `UPDATE users SET password = $1, "lastOtp" = null, "lastOtpSentAt" = null, "sessionVersion" = COALESCE("sessionVersion", 0) + 1 WHERE phone = $2 AND ("mustChangePassword" IS NOT TRUE)`,
      [hashedPassword, normalizedPhone],
    );
    if (result?.[1] === 0) throw new BadRequestException('Use your temporary password to sign in and set a new password.');

    return { message: 'Password reset successfully. You can now login with your new password.' };
  }

  async changePassword(userId: string, dto: ChangePasswordDto) {
    const change = async (repo: Repository<User>) => {
      const user = await repo.findOne({ where: { id: userId, isActive: true }, lock: { mode: 'pessimistic_write' } });
      if (!user) throw new UnauthorizedException('User not found or inactive');
      const isAdmin = user.role === UserRole.ADMIN;
      if (isAdmin && !validAdminPassword(dto.newPassword)) {
        throw new BadRequestException('Admin passwords must be 12–50 characters and include uppercase, lowercase, a number, and a symbol.');
      }
      if (!isAdmin && !validNewPassword(dto.newPassword)) {
        throw new BadRequestException('Password must be between 6 and 50 characters.');
      }
      if (isAdmin && !dto.currentPassword) {
        throw new BadRequestException('Current password is required.');
      }
      if (user.mustChangePassword !== true && !dto.currentPassword) {
        throw new BadRequestException('Current password is required.');
      }
      if (dto.currentPassword && !(await bcrypt.compare(dto.currentPassword, user.password ?? ''))) {
        throw new BadRequestException('Current password is incorrect.');
      }
      if (await bcrypt.compare(dto.newPassword, user.password ?? '')) {
        throw new BadRequestException('New password must differ from your current password.');
      }
      const password = await bcrypt.hash(dto.newPassword, 10);
      const nextVersion = sessionVersion(user.sessionVersion) + 1;
      await repo.save({ ...user, password, mustChangePassword: false, sessionVersion: nextVersion });
      Object.assign(user, { password, mustChangePassword: false, sessionVersion: nextVersion });
      return user;
    };
    const user = this.userRepository.manager?.transaction
      ? await this.userRepository.manager.transaction((manager) => change(manager.getRepository(User)))
      : await change(this.userRepository);
    return this.login(user);
  }

  async logout(userId: string) {
    return { message: 'Logged out successfully' };
  }

  async refreshToken(refreshToken: string) {
    if (!refreshToken) {
      throw new UnauthorizedException('Refresh token required');
    }
    try {
      const payload = this.jwtService.verify(refreshToken);
      if (payload?.typ !== 'refresh') {
        throw new UnauthorizedException('Invalid refresh token');
      }
      if (payload?.role === 'staff') {
        throw new UnauthorizedException('Staff sessions cannot be refreshed via this endpoint');
      }
      const user = await this.userRepository.findOne({ where: { id: payload.sub, isActive: true } });
      if (!user || !sessionVersionMatches(payload.sv, user.sessionVersion)) {
        throw new UnauthorizedException('Session revoked. Please sign in again.');
      }
      return this.generateTokens(user);
    } catch (e) {
      if (e instanceof UnauthorizedException) throw e;
      throw new UnauthorizedException('Invalid refresh token');
    }
  }

  private async generateTokens(user: User) {
    const base = { sub: user.id, phone: user.phone, role: user.role, sv: sessionVersion(user.sessionVersion) };
    const accessToken = this.jwtService.sign(
      { ...base, typ: 'access' },
      { expiresIn: process.env.JWT_EXPIRES_IN || '7d' },
    );
    const refreshToken = this.jwtService.sign(
      { sub: user.id, typ: 'refresh', sv: sessionVersion(user.sessionVersion) },
      { expiresIn: '30d' },
    );
    return { accessToken, refreshToken };
  }
}
