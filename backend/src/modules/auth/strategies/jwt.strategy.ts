import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../../../core/entities/user.entity';
import { StaffMember, StaffStatus } from '../../../core/entities/staff-member.entity';
import { resolveStaffPermissions } from '../../seller/staff-permissions';
import { sessionVersionMatches } from '../../../core/utils/password-security';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private readonly configService: ConfigService,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(StaffMember)
    private readonly staffRepository: Repository<StaffMember>,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.get('JWT_SECRET'),
    });
  }

  async validate(payload: any) {
    if (payload?.typ === 'refresh') {
      throw new UnauthorizedException('Refresh tokens cannot be used for API access');
    }

    if (payload.role === 'staff') {
      const staff = await this.staffRepository.findOne({
        where: { id: payload.sub, status: StaffStatus.ACTIVE },
        relations: ['shop'],
      });

      if (!staff) {
        throw new UnauthorizedException('Staff account not found or inactive');
      }
      if (!sessionVersionMatches(payload.sv, staff.sessionVersion)) {
        throw new UnauthorizedException('Session revoked. Please sign in again.');
      }

      return {
        id: staff.id,
        role: 'staff',
        staffRole: staff.role,
        staffId: staff.staffId,
        shopId: staff.shopId,
        shopName: staff.shop?.name,
        name: staff.name,
        mustChangePassword: staff.mustChangePassword === true,
        permissions: resolveStaffPermissions(staff.role),
      };
    }

    const user = await this.userRepository.findOne({
      where: { id: payload.sub, isActive: true },
    });

    if (!user) {
      throw new UnauthorizedException('User not found or inactive');
    }
    if (!sessionVersionMatches(payload.sv, user.sessionVersion)) {
      throw new UnauthorizedException('Session revoked. Please sign in again.');
    }

    return {
      id: user.id,
      phone: user.phone,
      email: user.email,
      role: user.role,
      name: user.name,
      mustChangePassword: user.mustChangePassword === true,
    };
  }
}
