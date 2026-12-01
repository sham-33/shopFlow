import { parseProductRows } from '../../src/workers/parse-product-rows.js';

/** The rows of a CSV body, numbered as in the file: the header is line 1. */
const rows = (...texts: string[]) => texts.map((text, i) => ({ line: i + 2, text }));

describe('parseProductRows', () => {
  it('reads valid rows, keeping the line, the price in rupees and the quantity', () => {
    expect(parseProductRows(rows('TEE-RED-M,Red Tee,499.50,10', 'MUG-1,Mug,0,0'))).toEqual({
      products: [
        { line: 2, sku: 'TEE-RED-M', name: 'Red Tee', price: 499.5, quantity: 10 },
        { line: 3, sku: 'MUG-1', name: 'Mug', price: 0, quantity: 0 },
      ],
      errors: [],
    });
  });

  it.each([
    ['a name in quotes with a comma', 'TEE-1,"Tee, red",10,1', 'Tee, red'],
    ['a doubled quote inside quotes', 'TEE-1,"The ""best"" tee",10,1', 'The "best" tee'],
    ['spaces around the cells', '  TEE-1 , Red Tee ,10,1', 'Red Tee'],
  ])('reads %s', (_case, text, name) => {
    expect(parseProductRows(rows(text)).products[0]).toMatchObject({ sku: 'TEE-1', name });
  });

  it.each([
    ['a lower-case SKU', 'tee-1,Tee,10,1', 'sku may contain only A-Z, 0-9 and hyphens'],
    ['a one-letter SKU', 'T,Tee,10,1', 'sku must be longer than or equal to 2 characters'],
    [
      'a name over 200 characters',
      `TEE-1,${'N'.repeat(201)},10,1`,
      'name must be shorter than or equal to 200',
    ],
    ['a negative price', 'TEE-1,Tee,-1,1', 'price must not be less than 0'],
    ['a price with 3 decimals', 'TEE-1,Tee,10.005,1', 'price must be a number conforming'],
    ['a price in words', 'TEE-1,Tee,ten,1', 'price must be a number conforming'],
    [
      'a price above the column',
      'TEE-1,Tee,10000000000,1',
      'price must not be greater than 9999999999.99',
    ],
    ['a fractional quantity', 'TEE-1,Tee,10,1.5', 'quantity must be an integer number'],
    ['a negative quantity', 'TEE-1,Tee,10,-1', 'quantity must not be less than 0'],
    [
      'a quantity above one change',
      'TEE-1,Tee,10,1000001',
      'quantity must not be greater than 1000000',
    ],
    ['an empty price', 'TEE-1,Tee,,1', 'price is required'],
    ['several empty cells', ',Tee,,', 'sku, price, quantity are required'],
    ['too few columns', 'TEE-1,Tee', 'expected 4 columns (sku,name,price,quantity), got 2'],
    [
      'too many columns',
      'TEE-1,Tee,10,1,extra',
      'expected 4 columns (sku,name,price,quantity), got 5',
    ],
    ['an unclosed quote', 'TEE-1,"Tee,10,1', 'not valid CSV: Quote Not Closed'],
  ])('refuses %s, naming the column as written in the file', (_case, text, message) => {
    const { products, errors } = parseProductRows(rows(text));

    expect(products).toEqual([]);
    expect(errors).toEqual([{ line: 2, message: expect.stringContaining(message) as string }]);
  });

  it('reports every problem of a row in one message', () => {
    const { errors } = parseProductRows(rows('bad sku,Tee,-1,1.5'));

    expect(errors[0]?.message.split('; ')).toHaveLength(3);
  });

  it('keeps going after a bad row: one broken line never spoils the next', () => {
    const { products, errors } = parseProductRows(
      rows('TEE-1,"Tee,10,1', 'TEE-2,Tee,10,1', 'TEE-3,Tee,ten,1', 'TEE-4,Tee,10,1'),
    );

    expect(products.map(({ line }) => line)).toEqual([3, 5]);
    expect(errors.map(({ line }) => line)).toEqual([2, 4]);
  });

  it('returns nothing for no rows', () => {
    expect(parseProductRows([])).toEqual({ products: [], errors: [] });
  });
});
