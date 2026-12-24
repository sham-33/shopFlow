/**
 * Writes the policy PDFs that the support agent searches. To change a policy,
 * change the text here and run:
 *
 *   npm run policies:pdf
 *
 * Every rule must match what the services really do. Start each section with a
 * number ("1. ..."): the agent's search splits the documents there.
 */
import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { finished } from 'node:stream/promises';
import PDFDocument from 'pdfkit';
import { POLICY_DIR } from '../apps/support-agent-service/src/policies/read-policies.js';

interface Policy {
  file: string;
  title: string;
  intro: string;
  sections: [heading: string, ...paragraphs: string[]][];
}

/** Fixed, so the same text gives the same file. */
const EFFECTIVE = new Date('2026-12-24T00:00:00Z');

// "Rs", not the rupee sign: the standard PDF fonts do not have it.
const POLICIES: Policy[] = [
  {
    file: 'cancellation-and-refund-policy.pdf',
    title: 'ShopFlow Cancellation and Refund Policy',
    intro: 'How to cancel an order, and how you get your money back.',
    sections: [
      [
        'When you can cancel an order',
        'You can cancel an order while its stock is being checked, while it is waiting for payment, and after it is paid and confirmed. There is no cancellation fee and you do not have to give a reason.',
        'An order that has failed, or is already cancelled or refunded, cannot be cancelled again. A cancelled order cannot be reopened. Place a new order instead.',
      ],
      [
        'Cancelling part of an order',
        'A cancellation always covers the whole order. You cannot cancel single items or lower a quantity. To keep some of the items, cancel the order and place a new one for the items you want. The new order uses the prices and the stock of that moment.',
      ],
      [
        'How much you get back',
        'When you cancel a paid order you get back the full amount you paid. If you used a coupon, that is the total after the discount, not the price before it.',
        'If you cancel before the payment is taken, nothing is charged, so there is nothing to refund.',
      ],
      [
        'How and when the refund is paid',
        'A refund starts by itself when a paid order is cancelled. You do not have to ask for it. It always goes back to the payment method you used, and cannot be moved to another one.',
        'Wallet: the money is normally back in your ShopFlow wallet within a few minutes. UPI and card: ShopFlow sends the money back right away, and your bank normally shows it within 5 to 7 business days.',
        'The order shows CANCELLED until the refund is made, and REFUNDED after it.',
      ],
      [
        'When a payment fails',
        'If your payment is declined, the order is cancelled by itself and its items go back on sale. You are not charged, so there is no refund. The payment is not tried again. Place a new order to try again, with another payment method if you like.',
      ],
      [
        'When an item is out of stock',
        'An order is accepted only when every item in it is in stock. If one item is short, the whole order fails before any payment is taken. You are not charged. You can place a new order without that item or with fewer units.',
      ],
      [
        'Returns and exchanges',
        'ShopFlow has no separate process for returning or exchanging items, including items that are damaged or wrong. The way to get your money back is to cancel the order, which refunds it in full.',
      ],
    ],
  },
  {
    file: 'shopping-policy.pdf',
    title: 'ShopFlow Shopping Policy',
    intro: 'Payments, coupons, order limits, delivery, invoices and privacy.',
    sections: [
      [
        'Ways to pay',
        'You can pay with your ShopFlow wallet, by UPI or by card. All prices and payments are in Indian rupees. Cash on delivery, instalments (EMI) and splitting one order over two payment methods are not available.',
        'A card payment can be at most Rs 1,00,000 per order. A larger card payment is declined.',
      ],
      [
        'ShopFlow wallet',
        'You can add up to Rs 1,00,000 to your wallet at a time, and it can hold at most Rs 10,00,000. A wallet payment needs enough balance for the whole order. If the balance is too low, the payment fails and the order is cancelled.',
      ],
      [
        'Coupons and discounts',
        'You can use one coupon per order. A coupon works only while it is active and before its expiry date. Some coupons need a minimum order amount, which is checked before the discount is taken off.',
        'Enter the coupon when you place the order. It cannot be added to an order that is already placed.',
      ],
      [
        'Prices',
        'You pay the price shown when you place the order. If the price of a product changes later, up or down, your order keeps its price and the difference is not refunded or charged.',
      ],
      [
        'Order limits and changes',
        'One order can have up to 50 different products and up to 10 units of each product. An order cannot be changed after it is placed. That includes its items, quantities, coupon and payment method.',
      ],
      [
        'Delivery',
        'ShopFlow does not track deliveries and does not promise a delivery date. The status CONFIRMED means that an order is paid and its items are set aside for you. It does not mean that the order has been shipped or delivered.',
      ],
      [
        'Invoices',
        'An invoice is made as a PDF for every successful payment, normally within a few minutes. It lists the items, the discount and the total paid. An order that was not paid has no invoice.',
      ],
      [
        'Your privacy',
        "The support assistant sees only the orders of the customer who is signed in. It never shares one customer's orders with another, not even with family members or when it is given the order ID. It never needs your card number, UPI PIN or password, so do not share them in the chat.",
      ],
    ],
  },
];

async function write({ file, title, intro, sections }: Policy): Promise<string> {
  const path = join(POLICY_DIR, file);
  const doc = new PDFDocument({
    size: 'A4',
    margin: 60,
    info: { Title: title, Author: 'ShopFlow', CreationDate: EFFECTIVE, ModDate: EFFECTIVE },
  });
  const out = doc.pipe(createWriteStream(path));
  doc.font('Helvetica-Bold').fontSize(20).text(title);
  doc.moveDown(0.4).font('Helvetica').fontSize(11).fillColor('#555555').text(intro);
  doc.text('Effective from 24 December 2026.').fillColor('black');
  for (const [index, [heading, ...paragraphs]] of sections.entries()) {
    const body = paragraphs.join('\n\n');
    doc.font('Helvetica').fontSize(11);
    // Keep a section on one page, so its heading never stands alone.
    const needed = doc.heightOfString(body, { lineGap: 3 }) + 60;
    if (doc.y + needed > doc.page.height - doc.page.margins.bottom) {
      doc.addPage();
    } else {
      doc.moveDown(1.2);
    }
    doc
      .font('Helvetica-Bold')
      .fontSize(13)
      .text(`${index + 1}. ${heading}`);
    doc.moveDown(0.4).font('Helvetica').fontSize(11);
    for (const paragraph of paragraphs) {
      doc.text(paragraph, { lineGap: 3, paragraphGap: 6 });
    }
  }
  doc.end();
  await finished(out);
  return path;
}

await mkdir(POLICY_DIR, { recursive: true });
for (const policy of POLICIES) {
  console.log(await write(policy));
}
