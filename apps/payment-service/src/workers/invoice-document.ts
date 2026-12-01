import PDFDocument from 'pdfkit';

/** Everything an invoice shows, as plain data a worker thread can receive. Money in paise. */
export interface InvoiceData {
  readonly paymentId: string;
  readonly orderId: string;
  readonly customerId: string;
  readonly method: string;
  readonly currency: string;
  /** ISO time of the payment. */
  readonly paidAt: string;
  /** Empty when the order service did not send them: the invoice then shows the total only. */
  readonly lines: readonly {
    readonly sku: string;
    readonly name: string;
    readonly quantity: number;
    readonly unitPricePaise: number;
  }[];
  readonly subtotalPaise: number | null;
  readonly discountPaise: number | null;
  readonly couponCode: string | null;
  readonly totalPaise: number;
}

/** What goes on the page, in order, already formatted. */
export interface InvoiceLayout {
  readonly title: string;
  readonly facts: [label: string, value: string][];
  readonly table: { readonly header: string[]; readonly rows: string[][] } | null;
  readonly totals: [label: string, value: string][];
}

const PAID_AT_FORMAT = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kolkata',
});
const GROUPING = new Intl.NumberFormat('en-IN');

/**
 * Paise as text with Indian digit grouping, for example `INR 1,00,079.09`.
 * Whole-number arithmetic only. The currency code, not ₹: the PDF's
 * standard fonts have no rupee sign.
 */
export function formatMoney(paise: number, currency: string): string {
  const rupees = Math.floor(paise / 100);
  const rest = paise % 100;
  return `${currency} ${GROUPING.format(rupees)}.${String(rest).padStart(2, '0')}`;
}

/** Decides what the invoice says; renderInvoicePdf only draws it. */
export function invoiceLayout(invoice: InvoiceData): InvoiceLayout {
  const money = (paise: number): string => formatMoney(paise, invoice.currency);
  const totals: [string, string][] = [];
  if (invoice.subtotalPaise !== null) {
    totals.push(['Subtotal', money(invoice.subtotalPaise)]);
  }
  if (invoice.discountPaise !== null && invoice.discountPaise > 0) {
    const label = invoice.couponCode ? `Discount (${invoice.couponCode})` : 'Discount';
    totals.push([label, `- ${money(invoice.discountPaise)}`]);
  }
  totals.push(['Total paid', money(invoice.totalPaise)]);
  return {
    title: 'ShopFlow invoice',
    facts: [
      ['Order', invoice.orderId],
      ['Payment', invoice.paymentId],
      ['Customer', invoice.customerId],
      ['Paid on', `${PAID_AT_FORMAT.format(new Date(invoice.paidAt))} IST`],
      ['Paid by', invoice.method],
    ],
    table:
      invoice.lines.length === 0
        ? null
        : {
            header: ['SKU', 'Item', 'Qty', 'Unit price', 'Amount'],
            rows: invoice.lines.map(({ sku, name, quantity, unitPricePaise }) => [
              sku,
              name,
              String(quantity),
              money(unitPricePaise),
              money(quantity * unitPricePaise),
            ]),
          },
    totals,
  };
}

/** Left edge and width of each table column, in points on an A4 page. */
const COLUMNS = [
  { x: 50, width: 115 },
  { x: 170, width: 165 },
  { x: 340, width: 35 },
  { x: 380, width: 80 },
  { x: 465, width: 80 },
];
const ROW_HEIGHT = 18;
const PAGE_BOTTOM = 780;

/** Draws the invoice as an A4 PDF. */
export function renderInvoicePdf(
  invoice: InvoiceData,
  { compress = true }: { compress?: boolean } = {},
): Promise<Buffer> {
  const layout = invoiceLayout(invoice);
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 50,
      compress,
      info: { Title: `Invoice for order ${invoice.orderId}`, Author: 'ShopFlow' },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.font('Helvetica-Bold').fontSize(20).text(layout.title, 50, 50);
    let y = 90;
    doc.fontSize(10);
    for (const [label, value] of layout.facts) {
      doc.font('Helvetica-Bold').text(label, 50, y);
      doc.font('Helvetica').text(value, 145, y);
      y += 16;
    }
    y += 20;

    const row = (cells: string[], bold = false): void => {
      if (y > PAGE_BOTTOM) {
        doc.addPage();
        y = 50;
      }
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica');
      cells.forEach((cell, i) => {
        const { x, width } = COLUMNS[i] ?? { x: 50, width: 90 };
        // One line per row: a cell too long for its column is cut short.
        doc.text(fit(doc, cell, width), x, y, {
          width,
          lineBreak: false,
          align: i >= 2 ? 'right' : 'left',
        });
      });
      y += ROW_HEIGHT;
    };
    if (layout.table) {
      row(layout.table.header, true);
      layout.table.rows.forEach((cells) => row(cells));
      y += 10;
    }
    // A total's label may be longer than a column: it gets the width left of the amount.
    const amount = COLUMNS[COLUMNS.length - 1] ?? { x: 465, width: 80 };
    for (const [label, value] of layout.totals) {
      if (y > PAGE_BOTTOM) {
        doc.addPage();
        y = 50;
      }
      doc.font(label === 'Total paid' ? 'Helvetica-Bold' : 'Helvetica');
      doc.text(label, 50, y, { width: amount.x - 60, align: 'right', lineBreak: false });
      doc.text(value, amount.x, y, { width: amount.width, align: 'right', lineBreak: false });
      y += ROW_HEIGHT;
    }
    doc.end();
  });
}

/** The text, cut short with "..." when it is wider than the column in the current font. */
function fit(doc: PDFKit.PDFDocument, text: string, width: number): string {
  if (doc.widthOfString(text) <= width) {
    return text;
  }
  let cut = text;
  while (cut.length > 0 && doc.widthOfString(`${cut}...`) > width) {
    cut = cut.slice(0, -1);
  }
  return `${cut}...`;
}
