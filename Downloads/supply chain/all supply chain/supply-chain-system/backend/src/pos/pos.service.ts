import { Injectable, BadRequestException, NotFoundException, ForbiddenException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { PO, POStatus, Quote, QuoteStatus, QuoteItem, POItem } from '@/database/entities';
import { CreatePODto, ConfirmPODto, UpdatePODto } from './dtos';
import { generateDocumentNumber } from '@/common/utils/string.utils';

@Injectable()
export class POsService {
  constructor(
    @InjectRepository(PO)
    private posRepository: Repository<PO>,
    @InjectRepository(POItem)
    private poItemRepository: Repository<POItem>,
    @InjectRepository(Quote)
    private quoteRepository: Repository<Quote>,
    @InjectRepository(QuoteItem)
    private quoteItemRepository: Repository<QuoteItem>,
    private dataSource: DataSource,
  ) {}

  /**
   * Create a new PO from a quote
   */
  async create(
    companyId: string,
    userId: string,
    dto: CreatePODto,
  ): Promise<PO> {
    // Verify quote exists and belongs to company
    const quote = await this.quoteRepository.findOne({
      where: {
        id: dto.quote_id,
        company_id: companyId,
        is_deleted: false,
      },
    });

    if (!quote) {
      throw new NotFoundException('Quote not found');
    }

    if (quote.status === QuoteStatus.CANCELLED) {
      throw new BadRequestException('Cannot create PO from cancelled quote');
    }

    // Generate PO number
    const poNumber = generateDocumentNumber('PO', companyId);

    const po = new PO();
    po.company_id = companyId;
    po.po_number = poNumber;
    po.quote_id = dto.quote_id;
    po.buyer_id = quote.buyer_id;
    po.status = POStatus.DRAFT;
    po.received_date = dto.received_date ? new Date(dto.received_date) : null;
    po.po_pdf_url = dto.po_pdf_url;
    po.created_by_id = userId;

    return this.posRepository.save(po);
  }

  /**
   * Find all POs for a company
   */
  async findAll(
    companyId: string,
    filters?: {
      buyerId?: string;
      status?: POStatus;
      quoteId?: string;
      skip?: number;
      take?: number;
    },
  ): Promise<{ data: PO[]; total: number }> {
    const query = this.posRepository
      .createQueryBuilder('po')
      .where('po.company_id = :companyId', { companyId })
      .andWhere('po.is_deleted = false');

    if (filters?.buyerId) {
      query.andWhere('po.buyer_id = :buyerId', { buyerId: filters.buyerId });
    }

    if (filters?.status) {
      query.andWhere('po.status = :status', { status: filters.status });
    }

    if (filters?.quoteId) {
      query.andWhere('po.quote_id = :quoteId', { quoteId: filters.quoteId });
    }

    query.orderBy('po.created_at', 'DESC');

    const skip = filters?.skip ?? 0;
    const take = filters?.take ?? 20;

    query.skip(skip).take(take);

    const [data, total] = await query.getManyAndCount();

    return { data, total };
  }

  /**
   * Find PO by ID with related quote
   */
  async findOne(poId: string, companyId: string): Promise<PO> {
    const po = await this.posRepository.findOne({
      where: { id: poId, company_id: companyId, is_deleted: false },
      relations: ['quote', 'quote.items'],
    });

    if (!po) {
      throw new NotFoundException('PO not found');
    }

    return po;
  }

  /**
   * Update PO (draft only)
   */
  async update(
    poId: string,
    companyId: string,
    dto: UpdatePODto,
  ): Promise<PO> {
    const po = await this.findOne(poId, companyId);

    if (po.status !== POStatus.DRAFT) {
      throw new ForbiddenException(
        'Can only update draft POs. Use confirm() once finalized.',
      );
    }

    if (dto.received_date) {
      po.received_date = new Date(dto.received_date);
    }

    if (dto.po_pdf_url) {
      po.po_pdf_url = dto.po_pdf_url;
    }

    if (dto.due_date) {
      po.due_date = new Date(dto.due_date);
    }

    po.version++;
    return this.posRepository.save(po);
  }

  /**
   * CRITICAL: Confirm PO and lock related quote atomically
   *
   * When a PO is confirmed:
   * 1. Validate quote totals match PO requirements
   * 2. Set PO status = CONFIRMED
   * 3. Set quote status = LOCKED
   * 4. Set quote.is_locked = true
   * 5. Set all quote_items.is_locked = true
   *
   * All in a single transaction (rollback on any failure)
   */
  async confirm(
    poId: string,
    companyId: string,
    dto: ConfirmPODto,
  ): Promise<PO> {
    // Step 1: Validation phase (outside transaction)
    const po = await this.findOne(poId, companyId);

    if (po.status !== POStatus.DRAFT) {
      throw new BadRequestException(
        `PO must be in DRAFT status to confirm. Current: ${po.status}`,
      );
    }

    if (!po.quote_id) {
      throw new BadRequestException('PO must be linked to a quote');
    }

    const quote = await this.quoteRepository.findOne({
      where: {
        id: po.quote_id,
        company_id: companyId,
        is_deleted: false,
      },
      relations: ['items'],
    });

    if (!quote) {
      throw new NotFoundException('Associated quote not found');
    }

    if (quote.is_locked) {
      throw new ForbiddenException(
        'Quote is already locked by another PO. Cannot confirm.',
      );
    }

    if (quote.status === QuoteStatus.CANCELLED) {
      throw new BadRequestException('Cannot confirm PO with cancelled quote');
    }

    // Validate totals match (important for data integrity)
    // PO totals should match quote totals
    // Note: In real scenario, you might allow small variances
    const quoteTotal = quote.total_sell_gross;

    // If PO has confirmed totals already, verify they match quote
    // If not, we'll use quote totals as confirmation
    if (po.confirmed_total_gross && po.confirmed_total_gross !== quoteTotal) {
      throw new BadRequestException(
        `PO totals mismatch. Quote: ${quoteTotal}, PO: ${po.confirmed_total_gross}`,
      );
    }

    // Step 2: Atomic transaction to lock quote + update PO
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      // Update PO status
      po.status = POStatus.CONFIRMED;
      po.totals_locked = true;
      po.confirmed_total_net = quote.total_sell_net;
      po.confirmed_total_vat = quote.total_sell_vat_amount;
      po.confirmed_total_gross = quote.total_sell_gross;
      po.version++;

      await queryRunner.manager.save(PO, po);

      // Lock quote
      quote.status = QuoteStatus.LOCKED;
      quote.is_locked = true;
      quote.version++;

      await queryRunner.manager.save(Quote, quote);

      // Lock all quote items
      const quoteItems = quote.items || [];
      for (const item of quoteItems) {
        if (!item.is_deleted) {
          item.is_locked = true;
        }
      }

      if (quoteItems.length > 0) {
        await queryRunner.manager.save(QuoteItem, quoteItems);
      }

      // Snapshot PO items (store confirmed values) - create POItem entries
      const poItems: POItem[] = [];
      for (const qi of quoteItems) {
        if (qi.is_deleted) continue;

        const pi = new POItem();
        pi.po_id = po.id;
        pi.line_number = qi.line_number ?? 0;
        pi.sku = qi.sku;
        pi.name = qi.name;
        pi.description = qi.description;
        pi.unit = qi.unit;
        pi.quantity = qi.quantity;
        pi.sell_net_per_unit = qi.sell_net_per_unit;
        pi.sell_net_line_total = qi.sell_net_line_total;
        pi.sell_vat_per_unit = qi.sell_vat_amount_per_unit;
        pi.sell_vat_line_total = qi.sell_vat_line_total;
        pi.sell_gross_line_total = qi.sell_gross_line_total;
        pi.quote_item_id = qi.id;

        poItems.push(pi);
      }

      if (poItems.length > 0) {
        await queryRunner.manager.save(POItem, poItems);
      }

      // Commit transaction
      await queryRunner.commitTransaction();

      return po;
    } catch (error) {
      // Rollback on any error
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  /**
   * Receive PO (mark as received, before confirmation)
   */
  async markReceived(poId: string, companyId: string): Promise<PO> {
    const po = await this.findOne(poId, companyId);

    if (po.status !== POStatus.DRAFT) {
      throw new BadRequestException('Only draft POs can be marked as received');
    }

    po.status = POStatus.RECEIVED;
    po.received_date = new Date();
    po.version++;

    return this.posRepository.save(po);
  }

  /**
   * Cancel PO (only if not confirmed)
   */
  async cancel(poId: string, companyId: string): Promise<PO> {
    const po = await this.findOne(poId, companyId);

    if (po.status === POStatus.CONFIRMED) {
      throw new ForbiddenException(
        'Cannot cancel confirmed PO. Quote is locked.',
      );
    }

    if (po.status === POStatus.CANCELLED) {
      throw new BadRequestException('PO is already cancelled');
    }

    po.status = POStatus.CANCELLED;
    po.version++;

    return this.posRepository.save(po);
  }

  /**
   * Soft delete PO (admin only)
   */
  async delete(poId: string, companyId: string): Promise<void> {
    const po = await this.findOne(poId, companyId);

    if (po.status === POStatus.CONFIRMED || po.status === POStatus.INVOICED) {
      throw new ForbiddenException(
        'Cannot delete confirmed or invoiced PO for audit compliance',
      );
    }

    po.is_deleted = true;
    await this.posRepository.save(po);
  }
}
