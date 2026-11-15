// CSV reader and product-import row checks. Pure code (no database, no network), unit-tested in tests/unit/edge-shared.test.js.
// The import template has ONE ROW PER VARIANT (colour + size). Rows with the same product_slug are one product.
//
// Columns (header names are case-insensitive):
//   REQUIRED: product_slug, product_name, category_slug, base_price, color, size, sku, on_hand
//   OPTIONAL: description, sale_price, sale_start, sale_end, tax_class, fit, status   (status default: draft)
// Prices are in RUPEES with up to 2 decimals (499 or 499.50) and are turned into paise without floating-point maths.
// This check looks only inside the file. It does NOT check against the database (existing SKUs, whether the category exists):
// that needs the product tables and happens in the commit step of the admin Products module (Phase 8).

export type CsvIssue = { row: number | null; field: string | null; message: string };
export type ImportRow = {
  row: number;
  product_slug: string;
  product_name: string;
  category_slug: string;
  description: string | null;
  base_price_minor: number;
  sale_price_minor: number | null;
  sale_start: string | null;
  sale_end: string | null;
  tax_class: string | null;
  fit: string | null;
  status: 'draft' | 'published' | 'archived';
  color: string;
  size: string;
  sku: string;
  on_hand: number;
};
export type ImportCheck = {
  ok: boolean;
  rows_read: number;
  products: number;
  variants: number;
  errors: CsvIssue[];
  warnings: CsvIssue[];
  truncated: boolean;
  preview: ImportRow[];
};

export const REQUIRED_COLUMNS = ['product_slug', 'product_name', 'category_slug', 'base_price', 'color', 'size', 'sku', 'on_hand'];
export const OPTIONAL_COLUMNS = ['description', 'sale_price', 'sale_start', 'sale_end', 'tax_class', 'fit', 'status'];
export const MAX_DATA_ROWS = 2000;
const MAX_ISSUES = 100;
const PREVIEW_ROWS = 50;

export class CsvParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CsvParseError';
  }
}

/** Reads CSV text into rows of text. Handles a BOM, quotes, "" inside quotes, commas and line breaks inside quotes, CRLF. */
export function parseCsv(input: string): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }
    if (ch === '"' && field === '') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch !== '\r') {
      field += ch;
    }
    i += 1;
  }
  if (inQuotes) throw new CsvParseError('A quoted value is never closed (a missing closing quote).');
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** "499" or "499.5" or "499.50" -> paise as a whole number, or null when it is not a valid price. No floating point. */
export function rupeesToMinor(value: string): number | null {
  const m = /^([0-9]{1,9})(?:\.([0-9]{1,2}))?$/.exec(value.trim());
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0') || '0');
}

/** YYYY-MM-DD that is a real calendar date. */
export function isIsoDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SKU = /^[A-Za-z0-9._-]{2,40}$/;
const STATUSES = ['draft', 'published', 'archived'];

export function validateProductCsv(text: string): ImportCheck {
  const errors: CsvIssue[] = [];
  const warnings: CsvIssue[] = [];
  let errorCount = 0;
  const err = (row: number | null, field: string | null, message: string) => {
    errorCount += 1;
    if (errors.length < MAX_ISSUES) errors.push({ row, field, message });
  };
  const warn = (row: number | null, field: string | null, message: string) => {
    if (warnings.length < MAX_ISSUES) warnings.push({ row, field, message });
  };
  const finish = (rows_read: number, products: number, variants: number, preview: ImportRow[]): ImportCheck => ({
    ok: errorCount === 0 && variants > 0,
    rows_read,
    products,
    variants,
    errors,
    warnings,
    truncated: errorCount > errors.length,
    preview,
  });

  let table: string[][];
  try {
    table = parseCsv(text);
  } catch (e) {
    err(null, null, e instanceof CsvParseError ? e.message : 'The file could not be read as CSV.');
    return finish(0, 0, 0, []);
  }
  if (table.length === 0) {
    err(null, null, 'The file is empty.');
    return finish(0, 0, 0, []);
  }

  // Header
  const header = table[0].map((h) => h.trim().toLowerCase());
  const index = new Map<string, number>();
  header.forEach((name, i) => {
    if (!name) return;
    if (index.has(name)) err(1, name, `The column "${name}" appears twice.`);
    else index.set(name, i);
    if (!REQUIRED_COLUMNS.includes(name) && !OPTIONAL_COLUMNS.includes(name)) warn(1, name, `The column "${name}" is not part of the template and is ignored.`);
  });
  for (const col of REQUIRED_COLUMNS) if (!index.has(col)) err(1, col, `The required column "${col}" is missing.`);
  if (errorCount > 0) return finish(Math.max(table.length - 1, 0), 0, 0, []);

  const records = table.slice(1).map((cells, i) => ({ row: i + 2, cells })).filter((r) => r.cells.some((c) => c.trim() !== ''));
  if (records.length === 0) {
    err(null, null, 'The file has a header but no product rows.');
    return finish(0, 0, 0, []);
  }
  if (records.length > MAX_DATA_ROWS) {
    err(null, null, `The file has ${records.length} rows. The limit is ${MAX_DATA_ROWS} per import; please split it.`);
    return finish(records.length, 0, 0, []);
  }

  const get = (cells: string[], col: string): string => (cells[index.get(col) as number] ?? '').trim();
  const getOpt = (cells: string[], col: string): string => (index.has(col) ? get(cells, col) : '');
  // Text that starts with = + - @ can run as a formula when someone opens an export in a spreadsheet.
  const safeText = (row: number, field: string, value: string, max: number, required: boolean): string | null => {
    if (value === '') {
      if (required) err(row, field, `${field} is required.`);
      return null;
    }
    if (value.length > max) err(row, field, `${field} is too long (maximum ${max} characters).`);
    if (/^[=+\-@]/.test(value)) err(row, field, `${field} cannot start with = + - or @.`);
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) err(row, field, `${field} contains hidden control characters.`);
    return value;
  };

  const rows: ImportRow[] = [];
  const skus = new Map<string, number>();
  const variantKeys = new Map<string, number>();
  const firstOfProduct = new Map<string, ImportRow>();

  for (const { row, cells } of records) {
    const slug = get(cells, 'product_slug');
    if (!SLUG.test(slug) || slug.length > 80) err(row, 'product_slug', 'product_slug must be lowercase letters, digits and single hyphens (maximum 80 characters).');
    const name = safeText(row, 'product_name', get(cells, 'product_name'), 150, true);
    const category = get(cells, 'category_slug');
    if (!SLUG.test(category) || category.length > 80) err(row, 'category_slug', 'category_slug must be lowercase letters, digits and single hyphens.');
    const description = safeText(row, 'description', getOpt(cells, 'description'), 5000, false);

    const base = rupeesToMinor(get(cells, 'base_price'));
    if (base === null || base <= 0) err(row, 'base_price', 'base_price must be a price in rupees above 0, such as 499 or 499.50.');
    const saleText = getOpt(cells, 'sale_price');
    let sale: number | null = null;
    if (saleText !== '') {
      sale = rupeesToMinor(saleText);
      if (sale === null || sale <= 0) err(row, 'sale_price', 'sale_price must be a price in rupees above 0.');
      else if (base !== null && sale >= base) err(row, 'sale_price', 'sale_price must be lower than base_price.');
    }
    const start = getOpt(cells, 'sale_start');
    const end = getOpt(cells, 'sale_end');
    if (start && !isIsoDate(start)) err(row, 'sale_start', 'sale_start must be a date written YYYY-MM-DD.');
    if (end && !isIsoDate(end)) err(row, 'sale_end', 'sale_end must be a date written YYYY-MM-DD.');
    if (start && end && isIsoDate(start) && isIsoDate(end) && end < start) err(row, 'sale_end', 'sale_end must not be before sale_start.');
    if ((start || end) && sale === null) warn(row, 'sale_start', 'Sale dates are given without a sale_price; they have no effect.');

    const color = safeText(row, 'color', get(cells, 'color'), 40, true);
    const size = safeText(row, 'size', get(cells, 'size'), 20, true);
    const fit = safeText(row, 'fit', getOpt(cells, 'fit'), 30, false);
    const taxClass = safeText(row, 'tax_class', getOpt(cells, 'tax_class'), 40, false);
    if (!taxClass) warn(row, 'tax_class', 'No tax_class: set one before this product can be sold.');

    const sku = get(cells, 'sku');
    if (!SKU.test(sku)) err(row, 'sku', 'sku must be 2 to 40 letters, digits, dots, underscores or hyphens.');
    const stockText = get(cells, 'on_hand');
    const stock = /^[0-9]{1,7}$/.test(stockText) ? Number(stockText) : null;
    if (stock === null) err(row, 'on_hand', 'on_hand must be a whole number, 0 or more.');

    const statusText = (getOpt(cells, 'status') || 'draft').toLowerCase();
    if (!STATUSES.includes(statusText)) err(row, 'status', 'status must be draft, published or archived.');

    const skuKey = sku.toLowerCase();
    if (SKU.test(sku)) {
      const seen = skus.get(skuKey);
      if (seen) err(row, 'sku', `This sku is already used in row ${seen}.`);
      else skus.set(skuKey, row);
    }
    if (color && size && SLUG.test(slug)) {
      const key = `${slug}|${color.toLowerCase()}|${size.toLowerCase()}`;
      const seen = variantKeys.get(key);
      if (seen) err(row, 'size', `This colour and size already appear for this product in row ${seen}.`);
      else variantKeys.set(key, row);
    }

    if (name && base !== null && stock !== null && color && size && SLUG.test(slug) && SLUG.test(category) && SKU.test(sku) && STATUSES.includes(statusText)) {
      const item: ImportRow = {
        row,
        product_slug: slug,
        product_name: name,
        category_slug: category,
        description,
        base_price_minor: base,
        sale_price_minor: sale,
        sale_start: start || null,
        sale_end: end || null,
        tax_class: taxClass,
        fit,
        status: statusText as ImportRow['status'],
        color,
        size,
        sku,
        on_hand: stock,
      };
      rows.push(item);
      const first = firstOfProduct.get(slug);
      if (!first) {
        firstOfProduct.set(slug, item);
      } else {
        const fields = ['product_name', 'category_slug', 'base_price_minor', 'sale_price_minor', 'sale_start', 'sale_end', 'tax_class', 'status'] as const;
        for (const f of fields) {
          if (first[f] !== item[f]) err(row, f, `${f} differs from row ${first.row} for the same product. Rows of one product must agree.`);
        }
      }
    }
  }

  return finish(records.length, firstOfProduct.size, rows.length, rows.slice(0, PREVIEW_ROWS));
}

// END OF FILE
