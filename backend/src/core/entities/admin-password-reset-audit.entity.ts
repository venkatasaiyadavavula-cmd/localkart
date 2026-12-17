import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('admin_password_reset_audit')
@Index('IDX_admin_password_reset_audit_target', ['targetUserId', 'createdAt'])
export class AdminPasswordResetAudit {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  adminId: string;

  @Column({ type: 'uuid' })
  targetUserId: string;

  @Column({ type: 'varchar', length: 20 })
  targetRole: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
