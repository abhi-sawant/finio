/**
 * Reads a bank's statement file into rows of text cells: CSV or TSV, the HTML tables and
 * tab-separated text many banks save as ".xls", real Excel 97–2003 `.xls` and `.xlsx`.
 *
 * Nothing leaves the device and nothing in the file is run: formulas give their saved result. Only
 * the cell text is read. Dates stored as Excel dates come out as `yyyy-MM-dd`.
 */

export class StatementFileError extends Error {}

/** Larger than any real statement; keeps a wrong or hostile file from freezing the app. */
export const MAX_STATEMENT_BYTES = 10 * 1024 * 1024;
const MAX_UNPACKED_BYTES = 60 * 1024 * 1024;
const MAX_ROWS = 20_000;
const MAX_COLUMNS = 100;

const UNREADABLE = "Couldn't read that file. Try downloading it from your bank as CSV";
const PROTECTED =
  'That file has a password. Open it in Excel, save a copy without one, then import the copy';

type Grid = string[][];

export async function readStatementFile(bytes: Uint8Array): Promise<Grid> {
  if (bytes.length > MAX_STATEMENT_BYTES) {
    throw new StatementFileError('That file is too large to be a statement');
  }
  let grid: Grid;
  try {
    if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) grid = await readXlsx(bytes);
    else if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0])) grid = readXls(bytes);
    else if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46])) {
      throw new StatementFileError(
        "PDF statements can't be read yet. Download the statement as CSV or Excel instead",
      );
    } else grid = readText(decodeText(bytes));
  } catch (error) {
    // Anything unexpected in someone else's file format ends up here, never as a crash.
    throw error instanceof StatementFileError ? error : new StatementFileError(UNREADABLE);
  }
  const rows = grid
    .slice(0, MAX_ROWS)
    .map((row) => Array.from(row.slice(0, MAX_COLUMNS), (cell) => cleanCell(cell ?? '')))
    .filter((row) => row.some((cell) => cell !== ''));
  if (rows.length === 0) throw new StatementFileError('There are no rows in that file');
  return rows;
}

function startsWith(bytes: Uint8Array, signature: number[]): boolean {
  return signature.every((byte, i) => bytes[i] === byte);
}

function cleanCell(cell: string): string {
  return cell.replace(/[\s\u00a0\ufeff]+/g, ' ').trim();
}

// ─── Text ────────────────────────────────────────────────────────────

export function decodeText(bytes: Uint8Array): string {
  if (startsWith(bytes, [0xff, 0xfe])) return new TextDecoder('utf-16le').decode(bytes);
  if (startsWith(bytes, [0xfe, 0xff])) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

export function readText(text: string): Grid {
  return /<table[\s>]/i.test(text) ? readHtmlTable(text) : readCsv(text);
}

/** The separator that appears most often outside quotes in the first lines. */
function detectSeparator(text: string): string {
  const counts = new Map([',', '\t', ';', '|'].map((c) => [c, 0]));
  let quoted = false;
  let lines = 0;
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    else if (char === '\n' && (lines += 1) >= 50) break;
    else if (!quoted && counts.has(char)) counts.set(char, counts.get(char)! + 1);
  }
  return [...counts.entries()].reduce((best, entry) => (entry[1] > best[1] ? entry : best))[0];
}

export function readCsv(text: string): Grid {
  const separator = detectSeparator(text);
  const rows: Grid = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const endCell = () => {
    row.push(cell);
    cell = '';
  };
  const endRow = () => {
    endCell();
    rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length && rows.length < MAX_ROWS; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = false;
    } else if (char === '"' && (cell.trim() === '' || cell === '=')) {
      // `="0012"` is how some banks stop Excel from dropping leading zeros.
      cell = '';
      quoted = true;
    } else if (char === separator) endCell();
    else if (char === '\n') endRow();
    else if (char !== '\r') cell += char;
  }
  if (cell !== '' || row.length > 0) endRow();
  return rows;
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] !== '#') return ENTITIES[name.toLowerCase()] ?? whole;
    const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

function readHtmlTable(html: string): Grid {
  const rows: Grid = [];
  const body = html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  for (const part of body.split(/<tr\b/i).slice(1, MAX_ROWS)) {
    const row: string[] = [];
    for (const match of part.matchAll(
      /<t[dh]\b([^>]*)>([\s\S]*?)(?=<\/t[dh]|<t[dh]\b|<\/tr|$)/gi,
    )) {
      row.push(decodeEntities(match[2].replace(/<[^>]*>/g, ' ')));
      const span = parseInt(/colspan\s*=\s*["']?(\d+)/i.exec(match[1])?.[1] ?? '1', 10);
      for (let i = 1; i < Math.min(span, MAX_COLUMNS); i += 1) row.push('');
    }
    rows.push(row);
  }
  return rows;
}

// ─── Shared by both Excel formats ────────────────────────────────────

/** Builds rows from cells that arrive with their position. */
class SheetBuilder {
  readonly rows: Grid = [];
  count = 0;

  set(row: number, column: number, text: string) {
    if (text === '' || row < 0 || row >= MAX_ROWS || column < 0 || column >= MAX_COLUMNS) return;
    while (this.rows.length <= row) this.rows.push([]);
    const cells = this.rows[row];
    while (cells.length < column) cells.push('');
    cells[column] = text;
    this.count += 1;
  }
}

/** The sheet with the most in it: some banks put a cover sheet first. */
function fullest(sheets: SheetBuilder[]): Grid {
  if (sheets.length === 0) throw new StatementFileError(UNREADABLE);
  return sheets.reduce((best, sheet) => (sheet.count > best.count ? sheet : best)).rows;
}

const BUILT_IN_DATE_FORMATS = new Set([
  14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 34, 35, 36, 50, 51, 52, 53, 54, 57, 58,
]);

function isDateFormat(id: number, code: string | undefined): boolean {
  if (code === undefined) return BUILT_IN_DATE_FORMATS.has(id);
  return /[dy]/i.test(code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''));
}

/** Excel counts days from 1900 (or 1904 in files from old Macs). */
function numberText(value: number, isDate: boolean, from1904: boolean): string {
  if (isDate && value >= 1 && value < 100_000) {
    const days = Math.floor(value) + (from1904 ? 1462 : 0);
    return new Date(Date.UTC(1899, 11, 30) + days * 86_400_000).toISOString().slice(0, 10);
  }
  return String(Number(value.toPrecision(15)));
}

// ─── .xlsx: a zip of XML ─────────────────────────────────────────────

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_UNPACKED_BYTES) {
      await reader.cancel();
      throw new StatementFileError('That file is too large to be a statement');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

/** Finds files in a zip through its central directory; unpacks one on demand. */
function openZip(bytes: Uint8Array): (name: string) => Promise<string | null> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new StatementFileError(UNREADABLE);

  const entries = new Map<string, { method: number; size: number; offset: number }>();
  let at = view.getUint32(end + 16, true);
  for (let i = view.getUint16(end + 10, true); i > 0; i -= 1) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new StatementFileError(UNREADABLE);
    const nameLength = view.getUint16(at + 28, true);
    entries.set(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength)), {
      method: view.getUint16(at + 10, true),
      size: view.getUint32(at + 20, true),
      offset: view.getUint32(at + 42, true),
    });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }

  return async (name) => {
    const entry = entries.get(name);
    if (!entry) return null;
    const start =
      entry.offset +
      30 +
      view.getUint16(entry.offset + 26, true) +
      view.getUint16(entry.offset + 28, true);
    const data = bytes.subarray(start, start + entry.size);
    const xml = new TextDecoder().decode(entry.method === 0 ? data : await inflate(data));
    // Some writers prefix every tag ("<x:row>"); without the prefix one set of patterns fits all.
    return xml.replace(/<(\/?)[a-z0-9]+:/gi, '<$1');
  };
}

const attribute = (attributes: string, name: string): string | undefined => {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attributes);
  return match ? decodeEntities(match[1] ?? match[2] ?? '') : undefined;
};

/** Every `<name …>…</name>` or `<name …/>`, as [attributes, content]. */
function* elements(xml: string, name: string): Generator<[string, string]> {
  const pattern = new RegExp(`<${name}(\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</${name}>)`, 'g');
  for (const match of xml.matchAll(pattern)) yield [match[1] ?? '', match[2] ?? ''];
}

/** The text runs of a shared or inline string, without its phonetic guide. */
function richText(xml: string): string {
  let text = '';
  for (const [, run] of elements(xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, ''), 't')) text += run;
  return decodeEntities(text);
}

async function readXlsx(bytes: Uint8Array): Promise<Grid> {
  const file = openZip(bytes);
  const workbook = await file('xl/workbook.xml');
  if (workbook === null) throw new StatementFileError(UNREADABLE);
  const from1904 = [...elements(workbook, 'workbookPr')].some(([a]) =>
    ['1', 'true'].includes(attribute(a, 'date1904') ?? ''),
  );

  const targets = new Map<string, string>();
  for (const [a] of elements((await file('xl/_rels/workbook.xml.rels')) ?? '', 'Relationship')) {
    targets.set(attribute(a, 'Id') ?? '', attribute(a, 'Target') ?? '');
  }

  const strings: string[] = [];
  for (const [, item] of elements((await file('xl/sharedStrings.xml')) ?? '', 'si')) {
    strings.push(richText(item));
  }

  const styles = (await file('xl/styles.xml')) ?? '';
  const formats = new Map<number, string>();
  for (const [a] of elements(styles, 'numFmt')) {
    formats.set(Number(attribute(a, 'numFmtId')), attribute(a, 'formatCode') ?? '');
  }
  const dateStyles: boolean[] = [];
  for (const [, xfs] of elements(styles, 'cellXfs')) {
    for (const match of xfs.matchAll(/<xf\b([^>]*)>/g)) {
      const id = Number(attribute(match[1], 'numFmtId') ?? 0);
      dateStyles.push(isDateFormat(id, formats.get(id)));
    }
  }

  const sheets: SheetBuilder[] = [];
  for (const [a] of elements(workbook, 'sheet')) {
    if ((attribute(a, 'state') ?? 'visible') !== 'visible') continue;
    const target = targets.get(attribute(a, 'r:id') ?? '') ?? '';
    const xml = await file(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
    if (xml !== null) sheets.push(readXlsxSheet(xml, strings, dateStyles, from1904));
  }
  return fullest(sheets);
}

/** "C12" → column 2. */
function columnOf(reference: string): number {
  let column = 0;
  for (const letter of /^[A-Z]+/.exec(reference)?.[0] ?? '') {
    column = column * 26 + letter.charCodeAt(0) - 64;
  }
  return column - 1;
}

function readXlsxSheet(
  xml: string,
  strings: string[],
  dateStyles: boolean[],
  from1904: boolean,
): SheetBuilder {
  const sheet = new SheetBuilder();
  let row = -1;
  for (const [rowAttributes, cells] of elements(xml, 'row')) {
    row = Number(attribute(rowAttributes, 'r') ?? row + 2) - 1;
    let column = -1;
    for (const [a, content] of elements(cells, 'c')) {
      const reference = attribute(a, 'r');
      column = reference ? columnOf(reference) : column + 1;
      const type = attribute(a, 't') ?? 'n';
      if (type === 'inlineStr') {
        sheet.set(row, column, richText(content));
        continue;
      }
      const value = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(content)?.[1];
      if (value === undefined || type === 'e') continue;
      if (type === 's') sheet.set(row, column, strings[Number(value)] ?? '');
      else if (type === 'str') sheet.set(row, column, decodeEntities(value));
      else if (type === 'd') sheet.set(row, column, value.slice(0, 10));
      else if (type === 'n' && Number.isFinite(Number(value))) {
        const isDate = dateStyles[Number(attribute(a, 's') ?? 0)] ?? false;
        sheet.set(row, column, numberText(Number(value), isDate, from1904));
      }
    }
  }
  return sheet;
}

// ─── .xls: BIFF8 records inside an OLE container ─────────────────────

const END_OF_CHAIN = 0xfffffffa;

/** The named stream of an OLE compound file, or null. */
function openCompoundFile(bytes: Uint8Array): (name: string) => Uint8Array | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sectorSize = 1 << view.getUint16(30, true);
  const miniSize = 1 << view.getUint16(32, true);
  const miniCutoff = view.getUint32(56, true);
  const sectorAt = (sector: number) => (sector + 1) * sectorSize;
  const perSector = sectorSize / 4;
  /** No chain can be longer than the file; a loop in a broken one stops here. */
  const maxSectors = Math.ceil(bytes.length / sectorSize);

  const fatSectors: number[] = [];
  for (let i = 0; i < 109; i += 1) fatSectors.push(view.getUint32(76 + i * 4, true));
  let difat = view.getUint32(68, true);
  for (let guard = 0; difat < END_OF_CHAIN && guard < maxSectors; guard += 1) {
    for (let i = 0; i < perSector - 1; i += 1) {
      fatSectors.push(view.getUint32(sectorAt(difat) + i * 4, true));
    }
    difat = view.getUint32(sectorAt(difat) + (perSector - 1) * 4, true);
  }
  const fat: number[] = [];
  for (const sector of fatSectors) {
    if (sector >= END_OF_CHAIN) continue;
    for (let i = 0; i < perSector; i += 1) {
      const at = sectorAt(sector) + i * 4;
      // The last sector of a file cut short may be missing its end.
      fat.push(at + 4 <= bytes.length ? view.getUint32(at, true) : 0xffffffff);
    }
  }

  const chain = (first: number, table: number[], limit: number): number[] => {
    const sectors: number[] = [];
    for (let s = first; s < END_OF_CHAIN && s < table.length && sectors.length < limit; ) {
      sectors.push(s);
      s = table[s];
    }
    return sectors;
  };
  const join = (
    source: Uint8Array,
    sectors: number[],
    size: number,
    offsetOf: (sector: number) => number,
    length: number,
  ) => {
    const out = new Uint8Array(Math.min(length, sectors.length * size));
    sectors.forEach((sector, i) => {
      const room = out.length - i * size;
      if (room <= 0) return;
      const at = offsetOf(sector);
      out.set(source.subarray(at, at + Math.min(size, room)), i * size);
    });
    return out;
  };
  const stream = (first: number, length = Infinity) =>
    join(bytes, chain(first, fat, maxSectors), sectorSize, sectorAt, length);

  const directory = stream(view.getUint32(48, true));
  const entries = new DataView(directory.buffer);
  const files = new Map<string, { start: number; size: number }>();
  let root = { start: END_OF_CHAIN, size: 0 };
  for (let at = 0; at + 128 <= directory.length; at += 128) {
    const type = directory[at + 66];
    const nameLength = Math.max(0, Math.min(64, entries.getUint16(at + 64, true)) - 2);
    const name = new TextDecoder('utf-16le').decode(directory.subarray(at, at + nameLength));
    const entry = {
      start: entries.getUint32(at + 116, true),
      size: entries.getUint32(at + 120, true),
    };
    if (type === 5) root = entry;
    else if (type === 2) files.set(name.toLowerCase(), entry);
  }

  return (name) => {
    const entry = files.get(name.toLowerCase());
    if (!entry) return null;
    if (entry.size >= miniCutoff) return stream(entry.start, entry.size);
    const miniFatBytes = stream(view.getUint32(60, true));
    const miniView = new DataView(miniFatBytes.buffer);
    const miniFat = Array.from({ length: miniFatBytes.length / 4 }, (_, i) =>
      miniView.getUint32(i * 4, true),
    );
    const container = stream(root.start, root.size);
    return join(
      container,
      chain(entry.start, miniFat, miniFat.length),
      miniSize,
      (sector) => sector * miniSize,
      entry.size,
    );
  };
}

interface BiffRecord {
  type: number;
  data: Uint8Array;
}

/** Reads the strings of an SST, which may be cut anywhere and carried on in CONTINUE records. */
class StringReader {
  private segment = 0;
  private at = 0;

  private readonly segments: Uint8Array[];

  constructor(segments: Uint8Array[]) {
    this.segments = segments;
  }

  get done(): boolean {
    this.settle();
    return this.segment >= this.segments.length;
  }

  private settle() {
    while (this.segment < this.segments.length && this.at >= this.segments[this.segment].length) {
      this.segment += 1;
      this.at = 0;
    }
  }

  private byte(): number {
    this.settle();
    const data = this.segments[this.segment];
    if (!data) throw new StatementFileError(UNREADABLE);
    return data[this.at++];
  }

  uint16(): number {
    return this.byte() | (this.byte() << 8);
  }

  uint32(): number {
    return (this.uint16() | (this.uint16() << 16)) >>> 0;
  }

  private skip(count: number) {
    for (let left = count; left > 0 && !this.done; ) {
      const step = Math.min(left, this.segments[this.segment].length - this.at);
      this.at += step;
      left -= step;
    }
  }

  string(length: number): string {
    let flags = this.byte();
    const runs = flags & 0x08 ? this.uint16() : 0;
    const extra = flags & 0x04 ? this.uint32() : 0;
    let text = '';
    for (let i = 0; i < length; i += 1) {
      if (this.at >= this.segments[this.segment].length) {
        this.settle();
        // Text carried over starts with a fresh "is it 16-bit" flag.
        flags = this.byte();
      }
      text += String.fromCharCode(flags & 0x01 ? this.uint16() : this.byte());
    }
    this.skip(runs * 4 + extra);
    return text;
  }
}

function rkNumber(raw: number): number {
  let value: number;
  if (raw & 0x02) {
    value = raw >> 2;
  } else {
    const view = new DataView(new ArrayBuffer(8));
    view.setUint32(4, (raw & 0xfffffffc) >>> 0, true);
    value = view.getFloat64(0, true);
  }
  return raw & 0x01 ? value / 100 : value;
}

function readXls(bytes: Uint8Array): Grid {
  const open = openCompoundFile(bytes);
  if (open('EncryptedPackage')) throw new StatementFileError(PROTECTED);
  const book = open('Workbook');
  if (!book) throw new StatementFileError(UNREADABLE);
  const view = new DataView(book.buffer, book.byteOffset, book.byteLength);

  function* records(from: number): Generator<BiffRecord> {
    for (let at = from; at + 4 <= book!.length; ) {
      const length = view.getUint16(at + 2, true);
      yield { type: view.getUint16(at, true), data: book!.subarray(at + 4, at + 4 + length) };
      at += 4 + length;
    }
  }
  const u16 = (data: Uint8Array, at: number) => data[at] | (data[at + 1] << 8);
  const i32 = (data: Uint8Array, at: number) => u16(data, at) | (u16(data, at + 2) << 16);
  const f64 = (data: Uint8Array, at: number) =>
    new DataView(data.buffer, data.byteOffset, data.byteLength).getFloat64(at, true);

  let from1904 = false;
  const formats = new Map<number, string>();
  const styleFormats: number[] = [];
  const sheetOffsets: number[] = [];
  const stringSegments: Uint8Array[] = [];
  let inStrings = false;
  let first = true;
  for (const { type, data } of records(0)) {
    if (first && (type !== 0x0809 || u16(data, 0) !== 0x0600)) {
      throw new StatementFileError(UNREADABLE);
    }
    first = false;
    if (type === 0x0a) break;
    if (type === 0x2f) throw new StatementFileError(PROTECTED);
    if (type === 0x3c && inStrings) {
      stringSegments.push(data);
      continue;
    }
    inStrings = type === 0xfc;
    if (type === 0xfc) stringSegments.push(data.subarray(8));
    else if (type === 0x22) from1904 = u16(data, 0) === 1;
    else if (type === 0x41e) {
      formats.set(u16(data, 0), new StringReader([data.subarray(4)]).string(u16(data, 2)));
    } else if (type === 0xe0) styleFormats.push(u16(data, 2));
    // Visible worksheets only.
    else if (type === 0x85 && data[4] === 0 && data[5] === 0) {
      sheetOffsets.push(i32(data, 0) >>> 0);
    }
  }

  const strings: string[] = [];
  const reader = new StringReader(stringSegments);
  while (!reader.done) strings.push(reader.string(reader.uint16()));

  const dateStyles = styleFormats.map((id) => isDateFormat(id, formats.get(id)));
  const text = (value: number, style: number) =>
    numberText(value, dateStyles[style] ?? false, from1904);

  const sheets = sheetOffsets.map((offset) => {
    const sheet = new SheetBuilder();
    let depth = 0;
    let formulaCell: [number, number] | null = null;
    for (const { type, data } of records(offset)) {
      if (type === 0x0809) depth += 1;
      if (type === 0x0a && (depth -= 1) <= 0) break;
      // A chart embedded in the sheet has records of its own.
      if (depth > 1) continue;
      const row = data.length >= 6 ? u16(data, 0) : 0;
      const column = data.length >= 6 ? u16(data, 2) : 0;
      if (type === 0xfd) sheet.set(row, column, strings[i32(data, 6)] ?? '');
      else if (type === 0x204 || type === 0xd6) {
        sheet.set(row, column, new StringReader([data.subarray(8)]).string(u16(data, 6)));
      } else if (type === 0x203) sheet.set(row, column, text(f64(data, 6), u16(data, 4)));
      else if (type === 0x27e) {
        sheet.set(row, column, text(rkNumber(i32(data, 6)), u16(data, 4)));
      } else if (type === 0xbd) {
        for (let at = 4, c = column; at + 6 <= data.length - 2; at += 6, c += 1) {
          sheet.set(row, c, text(rkNumber(i32(data, at + 2)), u16(data, at)));
        }
      } else if (type === 0x06) {
        if (u16(data, 12) !== 0xffff) sheet.set(row, column, text(f64(data, 6), u16(data, 4)));
        else if (data[6] === 0) formulaCell = [row, column];
      } else if (type === 0x207 && formulaCell) {
        const value = new StringReader([data.subarray(2)]).string(u16(data, 0));
        sheet.set(formulaCell[0], formulaCell[1], value);
        formulaCell = null;
      }
    }
    return sheet;
  });
  return fullest(sheets);
}
