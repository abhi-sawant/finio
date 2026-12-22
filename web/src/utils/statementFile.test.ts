import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { decodeText, readCsv, readStatementFile } from './statementFile';
import { detectColumns, parseStatement } from './statementImport';

const sample = (name: string) =>
  new Uint8Array(
    readFileSync(
      fileURLToPath(new URL(`../../../spec/fixtures/statements/${name}`, import.meta.url)),
    ),
  );
const text = (value: string) => new TextEncoder().encode(value);

async function linesOf(name: string, isCard = false) {
  const grid = await readStatementFile(sample(name));
  return parseStatement(grid, detectColumns(grid, isCard)).lines.map((l) => [
    l.date,
    l.type,
    l.amount,
    l.name,
  ]);
}

describe('readStatementFile', () => {
  it('reads an Excel 97 workbook, skipping its cover and hidden sheets', async () => {
    const grid = await readStatementFile(sample('bank.xls'));
    expect(grid[0]).toEqual(['HDFC BANK Ltd.']);
    expect(grid[3].slice(0, 5)).toEqual([
      '2026-06-01',
      'UPI-SWIGGY-SWIGGY@YBL-YESB0YBLUPI-415212345678-PAYMENT',
      '0000415212345678',
      '01/06/26',
      '450.5',
    ]);
    // Long texts are carried over several records, some cut in the middle of a string.
    const long = grid.filter((row) => row[1]?.includes('Café ₹'));
    expect(long).toHaveLength(60);
    long.forEach((row, i) => {
      expect(row[1]).toBe(`${i} ${'Café ₹ statement '.repeat(40).trim()}`);
    });
    expect(await linesOf('bank.xls')).toEqual([
      ['2026-06-01', 'expense', 450.5, 'SWIGGY'],
      ['2026-06-02', 'income', 85000, 'ACME CORP'],
      ['2026-06-05', 'expense', 1299, 'AMAZON'],
      ['2026-06-15', 'expense', 2000, ''],
    ]);
  });

  it('reads small workbooks and every way numbers are stored', async () => {
    expect(await readStatementFile(sample('small.xls'))).toEqual([
      ['Date'],
      ['3.25', '0.333333333333333', '-7', '1234567.89'],
    ]);
  });

  it('reads an .xlsx', async () => {
    expect(await linesOf('bank.xlsx')).toEqual([
      ['2026-06-01', 'expense', 450.5, 'SWIGGY & CO'],
      ['2026-06-02', 'income', 85000, 'ACME CORP'],
      ['2026-06-15', 'income', 1234.5, ''],
    ]);
  });

  it('reads the text and HTML files banks call .xls', async () => {
    expect(await linesOf('tabs.xls')).toEqual([
      ['2026-06-01', 'expense', 450.5, 'SWIGGY'],
      ['2026-06-02', 'income', 85000, 'ACME CORP'],
    ]);
    expect((await readStatementFile(sample('tabs.xls')))[0][2]).toBe('SAM CAFÉ');
    expect(await linesOf('table.xls', true)).toEqual([
      ['2026-06-03', 'expense', 312, ''],
      ['2026-06-04', 'income', 5000, ''],
    ]);
  });

  it('says what is wrong with a file it cannot use', async () => {
    await expect(readStatementFile(text('%PDF-1.7 …'))).rejects.toThrow('PDF');
    await expect(readStatementFile(text(' \n , \n'))).rejects.toThrow('no rows');
    await expect(readStatementFile(sample('bank.xls').slice(0, 3000))).rejects.toThrow(
      /read that file|no rows/,
    );
    await expect(readStatementFile(sample('bank.xlsx').slice(0, 3000))).rejects.toThrow(
      'read that file',
    );
  });

  it('never hangs or crashes on damaged files', async () => {
    for (const name of ['bank.xls', 'small.xls', 'bank.xlsx']) {
      const original = sample(name);
      for (let seed = 1; seed <= 60; seed += 1) {
        const bytes = original.slice();
        for (let i = 0; i < 12; i += 1) {
          bytes[(seed * 7919 * (i + 1)) % Math.min(bytes.length, 4096)] =
            (seed * 31 + i * 17) % 256;
        }
        await readStatementFile(bytes).catch((e: Error) => expect(e.name).toBe('Error'));
      }
    }
  });
});

describe('text files', () => {
  it('handles quotes, separators and encodings', () => {
    expect(readCsv('a,"b, ""c""\nd",e\r\n1;2,3,4')).toEqual([
      ['a', 'b, "c"\nd', 'e'],
      ['1;2', '3', '4'],
    ]);
    expect(readCsv('a;b\n1,5;2')).toEqual([
      ['a', 'b'],
      ['1,5', '2'],
    ]);
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x41, 0, 0xb9, 0x20]))).toBe('A₹');
    expect(decodeText(new Uint8Array([0x43, 0xe9]))).toBe('Cé');
  });
});
