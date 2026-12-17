import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { DataSource, Repository } from 'typeorm';
import { AdminPasswordResetAudit } from '../../core/entities/admin-password-reset-audit.entity';
import { StaffMember, StaffStatus } from '../../core/entities/staff-member.entity';
import { User, UserRole } from '../../core/entities/user.entity';
import { generateTemporaryPassword, sessionVersion } from '../../core/utils/password-security';
import { AdminUsersQueryDto, ResettableRole } from './dto/admin-password-reset.dto';

export interface AdminAccount {
  id: string;
  name: string;
  phone: string;
  email?: string | null;
  role: ResettableRole;
  isActive: boolean;
  createdAt: Date;
  staffId?: string;
  shopName?: string;
}

@Injectable()
export class AdminPasswordResetService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(StaffMember) private readonly staff: Repository<StaffMember>,
    private readonly dataSource: DataSource,
  ) {}

  private assertAdmin(admin: { id: string; role: string }) {
    if (!admin?.id || admin.role !== UserRole.ADMIN) {
      throw new ForbiddenException('Administrator access required');
    }
  }

  async listUsers(query: AdminUsersQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const role = query.role ?? 'all';
    const search = query.search?.trim() ?? '';
    const term = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
    const digits = search.replace(/\D/g, '');
    const phoneDigits = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
    const phoneTerm = phoneDigits.length >= 3 ? `%${phoneDigits}%` : undefined;
    const take = page * limit;

    const userQuery = role !== 'staff' ? this.users.createQueryBuilder('account')
      .select(['account.id', 'account.name', 'account.phone', 'account.email', 'account.role', 'account.isActive', 'account.createdAt'])
      .where('account.role IN (:...roles)', { roles: role === 'all' ? [UserRole.CUSTOMER, UserRole.SELLER] : [role] }) : null;
    const staffQuery = role === 'all' || role === 'staff' ? this.staff.createQueryBuilder('account')
      .leftJoin('account.shop', 'shop')
      .select(['account.id', 'account.name', 'account.phone', 'account.staffId', 'account.status', 'account.createdAt', 'shop.name']) : null;

    if (search) {
      const predicate = (staff: boolean) => {
        const fields = staff ? 'account.name ILIKE :term OR account.staffId ILIKE :term' : 'account.name ILIKE :term OR account.email ILIKE :term';
        return `(${fields} OR account.phone ILIKE :term${phoneTerm ? ` OR regexp_replace(account.phone, '[^0-9]', '', 'g') ILIKE :phoneTerm` : ''})`;
      };
      const parameters = phoneTerm ? { term, phoneTerm } : { term };
      userQuery?.andWhere(predicate(false), parameters);
      staffQuery?.andWhere(predicate(true), parameters);
    }

    const [userResult, staffResult] = await Promise.all([
      userQuery ? userQuery.orderBy('account.createdAt', 'DESC').take(take).getManyAndCount() : Promise.resolve([[], 0] as [User[], number]),
      staffQuery ? staffQuery.orderBy('account.createdAt', 'DESC').take(take).getManyAndCount() : Promise.resolve([[], 0] as [StaffMember[], number]),
    ]);

    const accounts: AdminAccount[] = [
      ...userResult[0].map((u) => ({
        id: u.id, name: u.name, phone: u.phone, email: u.email, role: u.role as ResettableRole,
        isActive: u.isActive, createdAt: u.createdAt,
      })),
      ...staffResult[0].map((s) => ({
        id: s.id, name: s.name, phone: s.phone, role: 'staff' as const, staffId: s.staffId,
        shopName: s.shop?.name, isActive: s.status === StaffStatus.ACTIVE, createdAt: s.createdAt,
      })),
    ];
    accounts.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() || a.id.localeCompare(b.id));
    const total = userResult[1] + staffResult[1];
    return { data: accounts.slice((page - 1) * limit, page * limit), meta: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  }

  async resetPassword(admin: { id: string; role: string }, targetId: string, role?: ResettableRole | 'admin') {
    this.assertAdmin(admin);
    if (role === 'admin') throw new ForbiddenException('Administrator passwords cannot be reset here');

    const temporaryPassword = generateTemporaryPassword();
    const hash = await bcrypt.hash(temporaryPassword, 10);

    return this.dataSource.transaction(async (manager) => {
      const userRepo = manager.getRepository(User);
      const staffRepo = manager.getRepository(StaffMember);
      const auditRepo = manager.getRepository(AdminPasswordResetAudit);
      let targetRole: ResettableRole;
      let user: User | null = null;
      let staff: StaffMember | null = null;
      let updatedUser: User | null = null;
      let updatedStaff: StaffMember | null = null;

      user = await userRepo.findOne({ where: { id: targetId }, lock: { mode: 'pessimistic_write' } });
      if (user?.role === UserRole.ADMIN) throw new ForbiddenException('Administrator passwords cannot be reset here');
      if (user && role && user.role !== role) user = null;
      if (!user && (!role || role === 'staff')) {
        staff = await staffRepo.findOne({ where: { id: targetId }, lock: { mode: 'pessimistic_write' } });
      }
      if (user && (user.role === UserRole.CUSTOMER || user.role === UserRole.SELLER)) {
        targetRole = user.role;
        updatedUser = { ...user, password: hash, mustChangePassword: true, sessionVersion: sessionVersion(user.sessionVersion) + 1, lastOtp: null, lastOtpSentAt: null };
        await userRepo.save(updatedUser);
      } else if (staff) {
        targetRole = 'staff';
        const fields = { ...staff };
        Reflect.deleteProperty(fields, 'shop');
        updatedStaff = { ...fields, passwordHash: hash, mustChangePassword: true, sessionVersion: sessionVersion(staff.sessionVersion) + 1 } as StaffMember;
        await staffRepo.save(updatedStaff);
      } else {
        throw new NotFoundException('Account not found');
      }

      await auditRepo.insert({ adminId: admin.id, targetUserId: targetId, targetRole, createdAt: new Date() });
      if (updatedUser) Object.assign(user, updatedUser);
      if (updatedStaff) Object.assign(staff, updatedStaff);
      return { temporaryPassword };
    });
  }
}
