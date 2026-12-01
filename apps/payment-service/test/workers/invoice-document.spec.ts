import {
  formatMoney,
  type InvoiceData,
  invoiceLayout,
  renderInvoicePdf,
} from '../../src/workers/invoice-document.js';

const invoice: InvoiceData = {
  paymentId: 'c3a1b2d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
  orderId: '0b5a1f9e-3c2d-4e8f-9a7b-6c5d4e3f2a1b',
  customerId: '11111111-1111-4111-8111-111111111111',
  method: 'WALLET',
  currency: 'INR',
  paidAt: '2026-12-01T09:30:00.000Z',
  lines: [
    { sku: 'TSHIRT-RED-M', name: 'Red T-shirt (M)', quantity: 2, unitPricePaise: 49950 },
    { sku: 'MUG-BLUE', name: 'Blue Mug', quantity: 1, unitPricePaise: 19999 },
  ],
  subtotalPaise: 119899,
  discountPaise: 11990,
  couponCode: 'SAVE10',
  totalPaise: 107909,
};

describe('formatMoney', () => {
  it.each([
    [0, 'INR 0.00'],
    [5, 'INR 0.05'],
    [107909, 'INR 1,079.09'],
    [10_000_000, 'INR 1,00,000.00'],
    [999_999_999_999, 'INR 9,99,99,99,999.99'],
  ])('writes %s paise as %s, with Indian digit grouping', (paise, text) => {
    expect(formatMoney(paise, 'INR')).toBe(text);
  });
});

describe('invoiceLayout', () => {
  it('names the order, the payment, the customer, when it was paid (IST) and how', () => {
    expect(invoiceLayout(invoice).facts).toEqual([
      ['Order', invoice.orderId],
      ['Payment', invoice.paymentId],
      ['Customer', invoice.customerId],
      ['Paid on', '1 Dec 2026, 3:00 pm IST'],
      ['Paid by', 'WALLET'],
    ]);
  });

  it('lists every line with its amount', () => {
    expect(invoiceLayout(invoice).table).toEqual({
      header: ['SKU', 'Item', 'Qty', 'Unit price', 'Amount'],
      rows: [
        ['TSHIRT-RED-M', 'Red T-shirt (M)', '2', 'INR 499.50', 'INR 999.00'],
        ['MUG-BLUE', 'Blue Mug', '1', 'INR 199.99', 'INR 199.99'],
      ],
    });
  });

  it('shows the subtotal, the discount with its coupon, and the total paid', () => {
    expect(invoiceLayout(invoice).totals).toEqual([
      ['Subtotal', 'INR 1,198.99'],
      ['Discount (SAVE10)', '- INR 119.90'],
      ['Total paid', 'INR 1,079.09'],
    ]);
  });

  it('leaves out a discount of 0', () => {
    const totals = invoiceLayout({ ...invoice, discountPaise: 0, couponCode: null }).totals;

    expect(totals.map(([label]) => label)).toEqual(['Subtotal', 'Total paid']);
  });

  it('shows the total only when the order sent no details', () => {
    const layout = invoiceLayout({
      ...invoice,
      lines: [],
      subtotalPaise: null,
      discountPaise: null,
      couponCode: null,
    });

    expect(layout.table).toBeNull();
    expect(layout.totals).toEqual([['Total paid', 'INR 1,079.09']]);
  });
});

describe('renderInvoicePdf', () => {
  it('draws a one-page PDF', async () => {
    const pdf = (await renderInvoicePdf(invoice, { compress: false })).toString('latin1');

    expect(pdf.startsWith('%PDF-')).toBe(true);
    expect(pdf.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(pdf).toMatch(/\/Type \/Pages\s+\/Count 1/);
  });

  it('runs on to a new page when the lines do not fit', async () => {
    const lines = Array.from({ length: 80 }, (_, i) => ({
      sku: `SKU-${i}`,
      name: `Item ${i}`,
      quantity: 1,
      unitPricePaise: 100,
    }));

    const pdf = (await renderInvoicePdf({ ...invoice, lines }, { compress: false })).toString(
      'latin1',
    );

    expect(pdf).toMatch(/\/Type \/Pages\s+\/Count 3/);
  });

  it('keeps a row on one line when its SKU and name are too long for their columns', async () => {
    const lines = [
      {
        sku: 'S'.repeat(64),
        name: 'A very long product name '.repeat(8),
        quantity: 1,
        unitPricePaise: 100,
      },
    ];

    const pdf = (await renderInvoicePdf({ ...invoice, lines }, { compress: false })).toString(
      'latin1',
    );

    expect(pdf).toMatch(/\/Type \/Pages\s+\/Count 1/);
  });

  it('compresses by default', async () => {
    const [plain, compressed] = await Promise.all([
      renderInvoicePdf(invoice, { compress: false }),
      renderInvoicePdf(invoice),
    ]);

    expect(compressed.length).toBeLessThan(plain.length);
  });
});
