import { MainThreadCsvParser } from '../../src/workers/main-thread-csv.parser.js';
import { parseProductRows } from '../../src/workers/parse-product-rows.js';

describe('MainThreadCsvParser', () => {
  const parser = new MainThreadCsvParser();
  const lines = [
    { line: 2, text: 'TEE-1,Tee,10,1' },
    { line: 3, text: 'bad sku,Tee,10,1' },
  ];

  it('parses a chunk on the main thread, exactly as a worker would', async () => {
    expect(await parser.run(lines)).toEqual(parseProductRows(lines));
  });

  it('parses one chunk at a time', () => {
    expect(parser.concurrency).toBe(1);
  });
});
