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
import { Quote } from './quote.entity';
import { DeliveryNote } from './delivery-note.entity';
import { Invoice } from './invoice.entity';
import { POItem } from './po-item.entity';

export enum POStatus {
  DRAFT = 'draft',
  RECEIVED = 'received',
  CONFIRMED = 'confirmed', // Totals locked
  DELIVERED = 'delivered',
  INVOICED = 'invoiced',
  CANCELLED = 'cancelled',
}

@Entity('pos')
@Index(['company_id', 'po_number'], { unique: true })
@Index(['buyer_id', 'created_at'])
@Index(['quote_id'])
export class PO {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  po_number: string; // Buyer's PO number

  @Column({
    type: 'enum',
    enum: POStatus,
    default: POStatus.DRAFT,
  })
  status: POStatus;

  // PO PDF upload
  @Column({ nullable: true })
  po_pdf_url: string; // S3 signed URL

  @Column({ nullable: true })
  received_date: Date; // When PO was received/uploaded

  // Confirmed totals (locked after confirmation)
  @Column({ type: 'bigint', nullable: true })
  confirmed_total_net: number; // In halalah/cents

  @Column({ type: 'bigint', nullable: true })
  confirmed_total_vat: number;

  @Column({ type: 'bigint', nullable: true })
  confirmed_total_gross: number;

  @Column({ default: false })
  totals_locked: boolean;

  @Column({ type: 'int', default: 0 })
  version: number; // Optimistic locking

  @Column({ default: false })
  is_deleted: boolean;

  // Dates
  @Column({ type: 'varchar', default: 'SAR' })
  currency: string;

  @Column({ nullable: true })
  due_date: Date;

  // Relationships
  @Column('uuid')
  company_id: string;

  @Column('uuid')
  buyer_id: string;

  @ManyToOne(() => Buyer, (buyer) => buyer.pos, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  buyer: Buyer;

  @Column('uuid', { nullable: true })
  request_id: string;

  @ManyToOne(() => Request, (req) => req.pos, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  request: Request;

  @Column('uuid', { nullable: true })
  quote_id: string;

  @ManyToOne(() => Quote, (quote) => quote.pos, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  quote: Quote;

  @Column('uuid')
  created_by_id: string;

  @ManyToOne(() => User, (user) => user.created_pos, {
    nullable: false,
    onDelete: 'RESTRICT',
  })
  created_by: User;

  @CreateDateColumn()
  created_at: Date;

  @UpdateDateColumn()
  updated_at: Date;

  @OneToMany(() => DeliveryNote, (dn) => dn.po)
  delivery_notes: DeliveryNote[];

  @OneToMany(() => Invoice, (invoice) => invoice.po)
  invoices: Invoice[];

  @OneToMany(() => POItem, (item) => item.po)
  po_items: any[];

  @Column('uuid', { nullable: true })
  invoice_id: string;

  @Column({ nullable: true })
  invoiced_at: Date;

  @Column({ default: false })
  is_invoiced: boolean;
}
