import {
  Injectable,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import {
  Invoice,
  InvoiceStatus,
  InvoiceItem,
  PO,
  POStatus,
  Quote,
  QuoteStatus,
  QuoteItem,
  Buyer,
} from '@/database/entities';
import { generateDocumentNumber } from '@/common/utils/string.utils';

@Injectable()
export class InvoicesService {
  constructor(
    @InjectRepository(Invoice)
    private invoicesRepository: Repository<Invoice>,
    @InjectRepository(InvoiceItem)
    private invoiceItemRepository: Repository<InvoiceItem>,
    @InjectRepository(PO)
    private poRepository: Repository<PO>,
    @InjectRepository(Quote)
    private quoteRepository: Repository<Quote>,
    @InjectRepository(QuoteItem)
    private quoteItemRepository: Repository<QuoteItem>,
    @InjectRepository(Buyer)
    private buyerRepository: Repository<Buyer>,
    private dataSource: DataSource,
  ) {}

  /**
   * Generate an invoice from a confirmed PO.
   * - Only allowed when PO.status === CONFIRMED
   * - Related quote must be LOCKED
   * - Prevent duplicate invoice for same PO
   * - Copy confirmed totals directly from PO (no recalculation)
   * - status = ISSUED, issue_date = now, due_date = issue_date + buyer.payment_terms_days
   * - Invoice is locked (immutable except payments)
   * - Uses a transaction to ensure atomicity
   */
  async generateFromPO(poId: string): Promise<Invoice> {
    // Load PO with relations
    const po = await this.poRepository.findOne({
      where: { id: poId, is_deleted: false },
      relations: ['buyer', 'quote', 'po_items'],
    });

    if (!po) {
      throw new NotFoundException('PO not found');
    }

    if (po.status !== POStatus.CONFIRMED) {
      throw new BadRequestException('Invoice can only be generated from CONFIRMED PO');
    }

    if (!po.quote || po.quote.status !== QuoteStatus.LOCKED) {
      throw new BadRequestException('Related quote must be LOCKED before invoicing');
    }

    // Prevent obvious duplicate invoice for same PO (quick check)
    const existing = await this.invoicesRepository.findOne({
      where: { po_id: poId, is_deleted: false },
    });
    if (existing) {
      throw new BadRequestException('Invoice already exists for this PO');
    }

    const issueDate = new Date();
    const paymentDays = po.buyer?.default_payment_terms_days ?? 30;
    const dueDate = new Date(issueDate);
    dueDate.setDate(dueDate.getDate() + Number(paymentDays));

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    // Lock the PO row to avoid races (pessimistic write)
    const lockedPO = await queryRunner.manager
      .createQueryBuilder(PO, 'po')
      .setLock('pessimistic_write')
      .where('po.id = :id', { id: poId })
      .getOne();

    if (!lockedPO) {
      await queryRunner.rollbackTransaction();
      throw new NotFoundException('PO not found (after lock)');
    }

    // Re-check for existing invoice inside transaction to avoid race
    const existingInside = await queryRunner.manager.findOne(Invoice, {
      where: { po_id: poId, is_deleted: false },
    });
    if (existingInside) {
      await queryRunner.rollbackTransaction();
      throw new BadRequestException('Invoice already exists for this PO');
    }

    try {
      const invoice = new Invoice();
      invoice.invoice_number = generateDocumentNumber('INV', po.company_id);
      invoice.status = InvoiceStatus.ISSUED;
      invoice.company_id = po.company_id;
      invoice.buyer_id = po.buyer_id;
      invoice.po_id = po.id;
      invoice.created_by_id = po.created_by_id;
      invoice.total_net = po.confirmed_total_net ?? 0;
      invoice.total_vat = po.confirmed_total_vat ?? 0;
      invoice.total_gross = po.confirmed_total_gross ?? 0;
      invoice.amount_paid = 0;
      invoice.amount_remaining = invoice.total_gross;
      invoice.is_overdue = false;
      invoice.issue_date = issueDate;
      invoice.due_date = dueDate;
      invoice.vat_rate = po.quote?.sell_vat_rate ?? po.buyer?.vat_rate ?? 0;
      invoice.pdf_url = null;
      invoice.is_locked = true; // Locked to PO totals
      invoice.currency = po.currency ?? 'SAR';

      await queryRunner.manager.save(Invoice, invoice);

      // Copy all line items from the PO items snapshot (po_items) as source
      const qItems = po.po_items ?? [];
      const invoiceItems: InvoiceItem[] = [];

      for (const qi of qItems) {
        if (qi.is_deleted) continue;

        const ii = new InvoiceItem();
        ii.invoice_id = invoice.id;
        ii.line_number = qi.line_number ?? 0;
        ii.sku = qi.sku;
        ii.name = qi.name;
        ii.description = qi.description;
        ii.unit = qi.unit;
        ii.quantity = qi.quantity;
        ii.sell_net_per_unit = qi.sell_net_per_unit;
        ii.sell_net_line_total = qi.sell_net_line_total;
        ii.sell_vat_per_unit = qi.sell_vat_amount_per_unit;
        ii.sell_vat_line_total = qi.sell_vat_line_total;
        ii.sell_gross_line_total = qi.sell_gross_line_total;
        ii.quote_item_id = qi.id;
        ii.po_id = po.id;

        invoiceItems.push(ii);
      }

      if (invoiceItems.length > 0) {
        await queryRunner.manager.save(InvoiceItem, invoiceItems);
      }

      // Link invoice to PO and mark invoiced metadata (do not change PO.status)
      po.invoice_id = invoice.id;
      po.invoiced_at = new Date();
      po.is_invoiced = true;
      await queryRunner.manager.save(PO, po);

      await queryRunner.commitTransaction();

      return invoice;
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }
}
