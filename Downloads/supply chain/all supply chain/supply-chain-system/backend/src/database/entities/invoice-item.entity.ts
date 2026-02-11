import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  Index,
} from 'typeorm';
import { Invoice } from './invoice.entity';

@Entity('invoice_items')
@Index(['invoice_id'])
export class InvoiceItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  line_number: number;

  @Column()
  sku: string;

  @Column()
  name: string;

  @Column('text', { nullable: true })
  description: string;

  @Column()
  unit: string;

  @Column({ type: 'decimal', precision: 12, scale: 2 })
  quantity: number;

  // Sell side values copied (locked) from PO/Quote
  @Column({ type: 'bigint' })
  sell_net_per_unit: number;

  @Column({ type: 'bigint', default: 0 })
  sell_net_line_total: number;

  @Column({ type: 'bigint' })
  sell_vat_per_unit: number;

  @Column({ type: 'bigint', default: 0 })
  sell_vat_line_total: number;

  @Column({ type: 'bigint', default: 0 })
  sell_gross_line_total: number;

  // Relationship back to invoice
  @Column('uuid')
  invoice_id: string;

  @ManyToOne(() => Invoice, (inv) => inv.id, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  invoice: Invoice;

  // Reference to original quote item
  @Column('uuid', { nullable: true })
  quote_item_id: string;

  @Column('uuid', { nullable: true })
  po_id: string;

  @CreateDateColumn()
  created_at: Date;

  @UpdateDateColumn()
  updated_at: Date;
}
