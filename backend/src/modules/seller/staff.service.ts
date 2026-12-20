import {
  Injectable, BadRequestException, ForbiddenException,
  NotFoundException, ConflictException, Logger, UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { JwtService } from '@nestjs/jwt';
import { StaffMember, StaffRole, StaffStatus } from '../../core/entities/staff-member.entity';
import { Shop } from '../../core/entities/shop.entity';
import { MAX_STAFF, ROLE_PERMISSIONS, resolveStaffPermissions } from './staff-permissions';
import { normalizeStaffLoginId } from './staff-login-id.util';
import { sessionVersion, validNewPassword } from '../../core/utils/password-security';
import { ChangePasswordDto } from '../auth/dto/change-password.dto';

export { MAX_STAFF, ROLE_PERMISSIONS };

/** Permanent E2E staff account — Playwright tests log in with this ID/password. */
export const E2E_STAFF_ID = 'qa_test_worker';
export const E2E_STAFF_PASSWORD = 'Test@1234';

@Injectable()
export class StaffService {
  private readonly logger = new Logger(StaffService.name);

  constructor(
    @InjectRepository(StaffMember)
    private readonly staffRepo: Repository<StaffMember>,
    @InjectRepository(Shop)
    private readonly shopRepo: Repository<Shop>,
    private readonly jwtService: JwtService,
  ) {}

  async getStaff(ownerId: string) {
    const shop = await this.shopRepo.findOne({ where: { ownerId } });
    if (!shop) throw new ForbiddenException('Shop not found');

    const staff = await this.staffRepo.find({
      where: { shopId: shop.id },
      order: { createdAt: 'DESC' },
      select: ['id','name','phone','staffId','role','status','lastLoginAt','note','createdAt'],
    });

    return staff.map(s => ({
      ...s,
      permissions: resolveStaffPermissions(s.role),
      isOnline: s.lastLoginAt
        ? (Date.now() - new Date(s.lastLoginAt).getTime()) < 30 * 60 * 1000
        : false,
    }));
  }

  async addStaff(ownerId: string, dto: {
    name: string;
    phone: string;
    role?: StaffRole;
    note?: string;
    staffId?: string;
    password?: string;
  }) {
    const shop = await this.shopRepo.findOne({ where: { ownerId } });
    if (!shop) throw new ForbiddenException('Shop not found');

    const count = await this.staffRepo.count({ where: { shopId: shop.id, status: StaffStatus.ACTIVE } });
    if (count >= MAX_STAFF) {
      throw new BadRequestException(`Maximum ${MAX_STAFF} team members allowed per shop`);
    }

    const existingPhone = await this.staffRepo.findOne({ where: { phone: dto.phone } });
    if (existingPhone) throw new ConflictException('Phone number already used');

    const role = StaffRole.EMPLOYEE;

    let staffId = dto.staffId?.trim().toLowerCase();
    if (!staffId) {
      const shopCode = shop.name.substring(0, 3).toUpperCase().replace(/[^A-Z]/g, 'X') || 'LK';
      const suffix = Math.floor(1000 + Math.random() * 9000);
      staffId = `lk-${shopCode.toLowerCase()}-${suffix}`;
    } else {
      if (!/^[a-z0-9._+-]{4,30}$/.test(staffId)) {
        throw new BadRequestException('Login ID must be 4–30 characters (letters, numbers, _ . + -)');
      }
    }

    const existingId = await this.staffRepo.findOne({ where: { staffId } });
    if (existingId) throw new ConflictException('Login ID already taken. Choose another.');

    const password = dto.password?.trim() || `${dto.name.substring(0, 3).toLowerCase()}${dto.phone.slice(-4)}`;
    if (password.length < 4) {
      throw new BadRequestException('Password must be at least 4 characters');
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const staff = this.staffRepo.create({
      shopId: shop.id,
      name: dto.name,
      phone: dto.phone,
      role,
      staffId,
      passwordHash,
      note: dto.note,
      status: StaffStatus.ACTIVE,
    });

    await this.staffRepo.save(staff);

    this.logger.log(`Staff added: ${staffId} (${role}) to shop ${shop.name}`);

    return {
      id: staff.id,
      name: staff.name,
      phone: staff.phone,
      staffId: staff.staffId,
      role: staff.role,
      permissions: resolveStaffPermissions(staff.role),
      tempPassword: password,
      message: 'Share these login credentials with your team member.',
    };
  }

  async updateStaff(ownerId: string, staffMemberId: string, dto: {
    role?: StaffRole; note?: string;
  }) {
    const shop = await this.shopRepo.findOne({ where: { ownerId } });
    if (!shop) throw new ForbiddenException('Shop not found');

    const staff = await this.staffRepo.findOne({ where: { id: staffMemberId, shopId: shop.id } });
    if (!staff) throw new NotFoundException('Staff member not found');

    if (dto.note !== undefined) staff.note = dto.note;

    await this.staffRepo.save(staff);

    const { passwordHash, ...safeStaff } = staff;
    return { ...safeStaff, permissions: resolveStaffPermissions(staff.role) };
  }

  async removeStaff(ownerId: string, staffMemberId: string) {
    const shop = await this.shopRepo.findOne({ where: { ownerId } });
    if (!shop) throw new ForbiddenException('Shop not found');

    const staff = await this.staffRepo.findOne({ where: { id: staffMemberId, shopId: shop.id } });
    if (!staff) throw new NotFoundException('Staff member not found');

    staff.status = StaffStatus.INACTIVE;
    await this.staffRepo.save(staff);

    this.logger.log(`Staff deactivated: ${staff.staffId} from shop ${shop.name}`);
    return {
      success: true,
      message: `${staff.name} (@${staff.staffId}) has been removed. They can no longer log in to work.`,
      removedStaffId: staff.staffId,
      removedName: staff.name,
    };
  }

  async resetPassword(ownerId: string, staffMemberId: string, newPassword?: string) {
    const shop = await this.shopRepo.findOne({ where: { ownerId } });
    if (!shop) throw new ForbiddenException('Shop not found');

    const staff = await this.staffRepo.findOne({ where: { id: staffMemberId, shopId: shop.id } });
    if (!staff) throw new NotFoundException('Staff member not found');

    const password =
      staff.staffId === E2E_STAFF_ID
        ? E2E_STAFF_PASSWORD
        : newPassword?.trim() || `${staff.name.substring(0, 3).toLowerCase()}${Date.now().toString().slice(-4)}`;
    staff.passwordHash = await bcrypt.hash(password, 10);
    await this.staffRepo.save(staff);

    return { success: true, staffId: staff.staffId, newPassword: password, message: 'Password reset. Share with team member.' };
  }

  async changePassword(staffMemberId: string, dto: ChangePasswordDto) {
    if (!validNewPassword(dto.newPassword)) {
      throw new BadRequestException('Password must be between 6 and 50 characters.');
    }
    const change = async (repo: Repository<StaffMember>) => {
      const staff = await repo.findOne({ where: { id: staffMemberId, status: StaffStatus.ACTIVE }, relations: ['shop'], lock: { mode: 'pessimistic_write' } });
      if (!staff) throw new UnauthorizedException('Staff account not found or inactive');
      if (staff.mustChangePassword !== true) throw new BadRequestException('No password change is required.');
      if (dto.currentPassword && !(await bcrypt.compare(dto.currentPassword, staff.passwordHash))) {
        throw new BadRequestException('Current password is incorrect.');
      }
      if (await bcrypt.compare(dto.newPassword, staff.passwordHash)) {
        throw new BadRequestException('New password must differ from your temporary password.');
      }
      const passwordHash = await bcrypt.hash(dto.newPassword, 10);
      const nextVersion = sessionVersion(staff.sessionVersion) + 1;
      const fields = { ...staff };
      Reflect.deleteProperty(fields, 'shop');
      await repo.save({ ...fields, passwordHash, mustChangePassword: false, sessionVersion: nextVersion });
      Object.assign(staff, { passwordHash, mustChangePassword: false, sessionVersion: nextVersion });
      return staff;
    };
    const staff = this.staffRepo.manager?.transaction
      ? await this.staffRepo.manager.transaction((manager) => change(manager.getRepository(StaffMember)))
      : await change(this.staffRepo);
    const permissions = resolveStaffPermissions(staff.role);
    const token = this.jwtService.sign({
      sub: staff.id, staffId: staff.staffId, shopId: staff.shopId, role: 'staff',
      staffRole: staff.role, permissions, sv: sessionVersion(staff.sessionVersion), typ: 'access',
    });
    return { token, staff: { id: staff.id, name: staff.name, staffId: staff.staffId, role: staff.role, shopName: staff.shop?.name, permissions, mustChangePassword: false } };
  }

  async staffLogin(staffId: string, password: string) {
    const normalizedId = normalizeStaffLoginId(staffId);
    const authenticate = async (repo: Repository<StaffMember>) => {
      const staff = await repo.findOne({
        where: { staffId: normalizedId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!staff) return null;

      const now = Date.now();
      const lockedUntil = staff.loginLockedUntil ? new Date(staff.loginLockedUntil).getTime() : 0;
      if (lockedUntil > now) return null;
      if (lockedUntil && lockedUntil <= now) {
        staff.failedLoginAttempts = 0;
        staff.loginLockedUntil = null;
      }

      const valid = staff.status === StaffStatus.ACTIVE && await bcrypt.compare(password, staff.passwordHash);
      if (!valid) {
        staff.failedLoginAttempts = (staff.failedLoginAttempts ?? 0) + 1;
        if (staff.failedLoginAttempts >= 5) {
          staff.loginLockedUntil = new Date(now + 15 * 60 * 1000);
          this.logger.warn(`Login account locked userId=${staff.id} role=staff`);
        }
        await repo.save(staff);
        return null;
      }

      staff.failedLoginAttempts = 0;
      staff.loginLockedUntil = null;
      staff.lastLoginAt = new Date();
      await repo.save(staff);
      return staff;
    };
    const staff = this.staffRepo.manager?.transaction
      ? await this.staffRepo.manager.transaction((manager) => authenticate(manager.getRepository(StaffMember)))
      : await authenticate(this.staffRepo);
    if (!staff) throw new UnauthorizedException('Invalid credentials or too many attempts. Try again later.');
    const staffWithShop = await this.staffRepo.findOne({ where: { id: staff.id }, relations: ['shop'] }) ?? staff;

    const permissions = resolveStaffPermissions(staff.role);
    const token = this.jwtService.sign({
      sub: staff.id,
      staffId: staff.staffId,
      shopId: staff.shopId,
      role: 'staff',
      staffRole: staff.role,
      permissions,
      sv: sessionVersion(staff.sessionVersion),
      typ: 'access',
    });

    return {
      token,
      staff: {
        id: staff.id,
        name: staff.name,
        staffId: staff.staffId,
        role: staff.role,
        shopName: staffWithShop.shop?.name,
        permissions,
        mustChangePassword: staff.mustChangePassword === true,
      },
    };
  }
}
