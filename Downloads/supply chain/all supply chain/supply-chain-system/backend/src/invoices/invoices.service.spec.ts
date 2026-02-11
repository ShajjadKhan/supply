import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { InvoicesService } from './invoices.service';
import {
  Invoice,
  InvoiceItem,
  PO,
  POStatus,
  Quote,
  QuoteStatus,
  QuoteItem,
  Buyer,
} from '@/database/entities';
import { BadRequestException, NotFoundException } from '@nestjs/common';

describe('InvoicesService - generateFromPO', () => {
  let service: InvoicesService;
  let invoicesRepository: Repository<Invoice>;
  let invoiceItemRepository: Repository<InvoiceItem>;
  let poRepository: Repository<PO>;
  let quoteRepository: Repository<Quote>;
  let dataSource: DataSource;

  const mockPoId = 'po-123';
  const mockCompanyId = 'company-123';

  beforeEach(async () => {
    const mockInvoicesRepository = {
      findOne: jest.fn(),
      save: jest.fn(),
    };

    const mockInvoiceItemRepository = {
      save: jest.fn(),
    };

    const mockPoRepository = {
      findOne: jest.fn(),
      save: jest.fn(),
    };

    const mockQuoteRepository = {
      findOne: jest.fn(),
    };

    const mockQueryRunner = {
      connect: jest.fn().mockResolvedValue(undefined),
      startTransaction: jest.fn().mockResolvedValue(undefined),
      commitTransaction: jest.fn().mockResolvedValue(undefined),
      rollbackTransaction: jest.fn().mockResolvedValue(undefined),
      release: jest.fn().mockResolvedValue(undefined),
      manager: {
        save: jest.fn().mockImplementation((entity) => Promise.resolve(entity)),
      },
    };

    const mockDataSource = {
      createQueryRunner: jest.fn().mockReturnValue(mockQueryRunner),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InvoicesService,
        { provide: getRepositoryToken(Invoice), useValue: mockInvoicesRepository },
        { provide: getRepositoryToken(InvoiceItem), useValue: mockInvoiceItemRepository },
        { provide: getRepositoryToken(PO), useValue: mockPoRepository },
        { provide: getRepositoryToken(Quote), useValue: mockQuoteRepository },
        { provide: getRepositoryToken(QuoteItem), useValue: {} },
        { provide: getRepositoryToken(Buyer), useValue: {} },
        { provide: DataSource, useValue: mockDataSource },
      ],
    }).compile();

    service = module.get<InvoicesService>(InvoicesService);
    invoicesRepository = module.get<Repository<Invoice>>(getRepositoryToken(Invoice));
    invoiceItemRepository = module.get<Repository<InvoiceItem>>(getRepositoryToken(InvoiceItem));
    poRepository = module.get<Repository<PO>>(getRepositoryToken(PO));
    quoteRepository = module.get<Repository<Quote>>(getRepositoryToken(Quote));
    dataSource = module.get<DataSource>(DataSource);
  });

  it('should not generate invoice from unconfirmed PO', async () => {
    const mockPO = { id: mockPoId, status: POStatus.DRAFT } as any;
    jest.spyOn(poRepository, 'findOne').mockResolvedValueOnce(mockPO);

    await expect(service.generateFromPO(mockPoId)).rejects.toThrow(BadRequestException);
  });

  it('should prevent duplicate invoice for same PO', async () => {
    const mockPO = { id: mockPoId, status: POStatus.CONFIRMED, quote: { status: QuoteStatus.LOCKED } } as any;
    const existing = { id: 'inv-1', po_id: mockPoId } as any;

    jest.spyOn(poRepository, 'findOne').mockResolvedValueOnce(mockPO);
    jest.spyOn(invoicesRepository, 'findOne').mockResolvedValueOnce(existing);

    await expect(service.generateFromPO(mockPoId)).rejects.toThrow(BadRequestException);
  });

  it('should create invoice from confirmed PO and copy totals/items, set due date', async () => {
    const mockQuoteItem1 = {
      id: 'qi-1',
      line_number: 1,
      sku: 'SKU1',
      name: 'Item 1',
      description: 'Desc 1',
      unit: 'pcs',
      quantity: 2,
      sell_net_per_unit: 10000,
      sell_net_line_total: 20000,
      sell_vat_amount_per_unit: 1500,
      sell_vat_line_total: 3000,
      sell_gross_line_total: 23000,
      is_deleted: false,
    } as any;

    const mockQuote = {
      id: 'quote-1',
      status: QuoteStatus.LOCKED,
      sell_vat_rate: 15.0,
      items: [mockQuoteItem1],
    } as any;

    const mockBuyer = { id: 'buyer-1', default_payment_terms_days: 45 } as any;

    const mockPO = {
      id: mockPoId,
      company_id: 'company-1',
      buyer_id: mockBuyer.id,
      buyer: mockBuyer,
      status: POStatus.CONFIRMED,
      confirmed_total_net: 20000,
      confirmed_total_vat: 3000,
      confirmed_total_gross: 23000,
      quote: mockQuote,
      currency: 'SAR',
      created_by_id: 'user-1',
    } as any;

    jest.spyOn(poRepository, 'findOne').mockResolvedValueOnce(mockPO);
    jest.spyOn(invoicesRepository, 'findOne').mockResolvedValueOnce(null);

    const mockQueryRunner = dataSource.createQueryRunner() as any;

    const result = await service.generateFromPO(mockPoId);

    // Verify transaction run
    expect(mockQueryRunner.startTransaction).toHaveBeenCalled();
    expect(mockQueryRunner.commitTransaction).toHaveBeenCalled();

    // Verify invoice saved with PO totals
    expect(mockQueryRunner.manager.save).toHaveBeenCalledWith(
      Invoice,
      expect.objectContaining({
        total_net: 20000,
        total_vat: 3000,
        total_gross: 23000,
        status: expect.any(String),
        is_locked: true,
      }),
    );

    // Verify invoice items saved
    expect(mockQueryRunner.manager.save).toHaveBeenCalledWith(
      InvoiceItem,
      expect.arrayContaining([
        expect.objectContaining({ sku: 'SKU1', sell_gross_line_total: 23000 }),
      ]),
    );
    // Verify PO was updated with invoiced metadata (is_invoiced true)
    expect(mockQueryRunner.manager.save).toHaveBeenCalledWith(
      PO,
      expect.objectContaining({
        is_invoiced: true,
        invoiced_at: expect.any(Date),
      }),
    );

    // Verify due date is issue_date + buyer terms (45 days) by inspecting the saved Invoice
    const savedInvoiceCall = mockQueryRunner.manager.save.mock.calls.find((c) => c[0] === Invoice);
    const savedInvoice = savedInvoiceCall ? savedInvoiceCall[1] : null;
    expect(savedInvoice).toBeTruthy();
    const diffDays = Math.round((savedInvoice.due_date - savedInvoice.issue_date) / (1000 * 60 * 60 * 24));
    expect(diffDays).toBe(45);
  });
});
