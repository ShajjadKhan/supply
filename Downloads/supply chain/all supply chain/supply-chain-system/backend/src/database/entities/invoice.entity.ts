import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  OneToMany,
  Index,
} from 'typeorm';
import { User } from './user.entity';
import { Buyer } from './buyer.entity';
import { Request } from './request.entity';
import { PO } from './po.entity';
import { Payment } from './payment.entity';
import { InvoiceItem } from './invoice-item.entity';

export enum InvoiceStatus {
  DRAFT = 'draft',
  ISSUED = 'issued',
  SUBMITTED = 'submitted',
  PARTIALLY_PAID = 'partially_paid',
  PAID = 'paid',
  OVERDUE = 'overdue',
  CANCELLED = 'cancelled',
}

@Entity('invoices')
@Index(['company_id', 'invoice_number'], { unique: true })
@Index(['buyer_id', 'created_at'])
  @Index(['po_id'], { unique: true })
@Index(['status', 'due_date'])
export class Invoice {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  invoice_number: string;

  @Column({
    type: 'enum',
    enum: InvoiceStatus,
    default: InvoiceStatus.DRAFT,
  })
  status: InvoiceStatus;

  // Totals (all in halalah/cents, locked to PO)
  @Column({ type: 'bigint' })
  total_net: number; // Total before VAT

  @Column({ type: 'bigint' })
  total_vat: number; // Total VAT amount

  @Column({ type: 'bigint' })
  total_gross: number; // Total including VAT

  // Payment tracking
  @Column({ type: 'bigint', default: 0 })
  amount_paid: number; // Total paid so far

  @Column({ type: 'bigint', default: 0 })
  amount_remaining: number; // total_gross - amount_paid

  @Column({ default: false })
  is_overdue: boolean; // Computed: today > due_date && amount_remaining > 0

  // Dates
  @Column()
  issue_date: Date;

  @Column({ nullable: true })
  submit_date: Date; // When invoice was submitted to buyer

  @Column()
  due_date: Date; // Calculated from submit_date + payment_terms_days

  // VAT rate for this invoice
  @Column({ type: 'decimal', precision: 5, scale: 2 })
  vat_rate: number;

  // PDF
  @Column({ nullable: true })
  pdf_url: string;

  @Column({ default: true })
  is_locked: boolean; // Always locked to PO values

  @Column({ default: false })
  is_deleted: boolean;

  // Relationships
  @Column('uuid')
  company_id: string;

  @Column('uuid')
  buyer_id: string;

  @ManyToOne(() => Buyer, (buyer) => buyer.invoices, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  buyer: Buyer;

  @Column('uuid', { nullable: true })
  request_id: string;

  @ManyToOne(() => Request)
  request: Request;

  @Column('uuid')
  po_id: string;

  @ManyToOne(() => PO, (po) => po.invoices, {
    nullable: false,
    onDelete: 'RESTRICT',
  })
  po: PO;

  @Column('uuid')
  created_by_id: string;

  @ManyToOne(() => User, (user) => user.created_invoices, {
    nullable: false,
    onDelete: 'RESTRICT',
  })
  created_by: User;

  @Column({ type: 'varchar', default: 'SAR' })
  currency: string;

  @CreateDateColumn()
  created_at: Date;

  @UpdateDateColumn()
  updated_at: Date;

  @OneToMany(() => Payment, (payment) => payment.invoice)
  payments: Payment[];

  @OneToMany(() => InvoiceItem, (item) => item.invoice, { cascade: true })
  items: InvoiceItem[];
}
