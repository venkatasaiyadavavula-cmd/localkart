import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { ShopSuspensionReason } from './shop.entity';

@Entity('shop_suspension_audits')
@Index(['shopId', 'createdAt'])
export class ShopSuspensionAudit {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) shopId: string;
  @Column({ type: 'uuid', nullable: true }) adminId: string | null;
  @Column({ type: 'varchar', length: 32 }) reason: ShopSuspensionReason;
  @Column({ type: 'varchar', length: 240, nullable: true }) note: string | null;
  @Column({ type: 'varchar', length: 16 }) action: 'suspended' | 'reactivated';
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}
