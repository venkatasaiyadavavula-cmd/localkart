import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  Index,
} from 'typeorm';
import { Shop } from './shop.entity';

export enum CommissionBillStatus {
  PENDING   = 'pending',
  PAID      = 'paid',
  OVERDUE   = 'overdue',
}

@Entity('commission_bills')
@Index(['shopId', 'billDate'])
@Index(['status', 'billDate'])
export class CommissionBill {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Shop, { onDelete: 'CASCADE' })
  shop: Shop;

  @Column()
  shopId: string;

  @Column({ type: 'date' })
  billDate: string;

  /** Friday 00:00 IST start of the billing window; billDate is the due Friday. Legacy rows may still encode Saturday starts. */
  @Column({ type: 'date', nullable: true })
  weekStartDate: string | null;

  @Column({ type: 'int', default: 0 })
  orderCount: number;

  @Column({ type: 'decimal', precision: 12, scale: 2 })
  totalOrderValue: number;

  @Column({ type: 'decimal', precision: 12, scale: 2 })
  commissionAmount: number;

  @Column({ type: 'decimal', precision: 5, scale: 2, default: 10 })
  commissionPercent: number;

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  fineAmount: number;

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  videoUploadFees: number;

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  adCampaignFees: number;

  @Column({ type: 'int', default: 0 })
  daysOverdue: number;

  @Column({
    type: 'enum',
    enum: CommissionBillStatus,
    default: CommissionBillStatus.PENDING,
  })
  status: CommissionBillStatus;

  @Column({ nullable: true })
  razorpayOrderId: string;

  @Column({ nullable: true })
  razorpayPaymentId: string;

  @Column({ nullable: true, type: 'timestamp' })
  paidAt: Date;

  @Column({ nullable: true, type: 'timestamp' })
  reminderSentAt: Date;

  /** Offline / manual reconciliation reference (admin mark-paid). */
  @Column({ nullable: true })
  adminPaymentRef: string | null;

  @Column({ type: 'text', nullable: true })
  adminNote: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
