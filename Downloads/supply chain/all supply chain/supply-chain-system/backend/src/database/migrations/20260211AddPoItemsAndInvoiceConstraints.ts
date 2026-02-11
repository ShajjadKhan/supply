import { MigrationInterface, QueryRunner } from 'typeorm';

export class 20260211AddPoItemsAndInvoiceConstraints implements MigrationInterface {
  name = '20260211AddPoItemsAndInvoiceConstraints';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Create po_items table
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS po_items (
        id uuid PRIMARY KEY,
        line_number integer,
        sku varchar,
        name varchar,
        description text,
        unit varchar,
        quantity numeric(12,2),
        sell_net_per_unit bigint,
        sell_net_line_total bigint DEFAULT 0,
        sell_vat_per_unit bigint,
        sell_vat_line_total bigint DEFAULT 0,
        sell_gross_line_total bigint DEFAULT 0,
        po_id uuid,
        quote_item_id uuid,
        created_at timestamptz DEFAULT now(),
        updated_at timestamptz DEFAULT now()
      );
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_po_items_po_id ON po_items(po_id);
    `);

    // Create invoice_items table
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS invoice_items (
        id uuid PRIMARY KEY,
        line_number integer,
        sku varchar,
        name varchar,
        description text,
        unit varchar,
        quantity numeric(12,2),
        sell_net_per_unit bigint,
        sell_net_line_total bigint DEFAULT 0,
        sell_vat_per_unit bigint,
        sell_vat_line_total bigint DEFAULT 0,
        sell_gross_line_total bigint DEFAULT 0,
        invoice_id uuid,
        quote_item_id uuid,
        po_id uuid,
        created_at timestamptz DEFAULT now(),
        updated_at timestamptz DEFAULT now()
      );
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice_id ON invoice_items(invoice_id);
    `);

    // Add invoicing metadata to pos table
    await queryRunner.query(`
      ALTER TABLE pos
      ADD COLUMN IF NOT EXISTS invoice_id uuid;
    `);

    await queryRunner.query(`
      ALTER TABLE pos
      ADD COLUMN IF NOT EXISTS invoiced_at timestamptz;
    `);

    await queryRunner.query(`
      ALTER TABLE pos
      ADD COLUMN IF NOT EXISTS is_invoiced boolean DEFAULT false;
    `);

    // Ensure invoices.po_id column exists and add unique constraint/index
    await queryRunner.query(`
      ALTER TABLE invoices
      ADD COLUMN IF NOT EXISTS po_id uuid;
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_po_id_unique ON invoices(po_id);
    `);

    // Ensure company_id + invoice_number unique constraint exists
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_company_invoice_unique ON invoices(company_id, invoice_number);
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS idx_invoices_company_invoice_unique;`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_invoices_po_id_unique;`);
    await queryRunner.query(`ALTER TABLE invoices DROP COLUMN IF EXISTS po_id;`);
    await queryRunner.query(`ALTER TABLE pos DROP COLUMN IF EXISTS is_invoiced;`);
    await queryRunner.query(`ALTER TABLE pos DROP COLUMN IF EXISTS invoiced_at;`);
    await queryRunner.query(`ALTER TABLE pos DROP COLUMN IF EXISTS invoice_id;`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_invoice_items_invoice_id;`);
    await queryRunner.query(`DROP TABLE IF EXISTS invoice_items;`);
    await queryRunner.query(`DROP INDEX IF NOT EXISTS idx_po_items_po_id;`);
    await queryRunner.query(`DROP TABLE IF EXISTS po_items;`);
  }
}
