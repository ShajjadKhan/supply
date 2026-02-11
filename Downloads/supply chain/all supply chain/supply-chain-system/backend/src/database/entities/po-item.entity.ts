import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  Index,
} from 'typeorm';
import { PO } from './po.entity';

@Entity('po_items')
@Index(['po_id'])
export class POItem {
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

  // Confirmed sell/cost values (snapshotted at confirmation time)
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

  // Relationship back to PO
  @Column('uuid')
  po_id: string;

  @ManyToOne(() => PO, (po) => po.id, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  po: PO;

  // Reference to original quote item
  @Column('uuid', { nullable: true })
  quote_item_id: string;

  @CreateDateColumn()
  created_at: Date;

  @UpdateDateColumn()
  updated_at: Date;
}
