// @path: src/admin/lib/product-csv.js
/**
 * product-csv.js (PLAN_P8-B 009): the CSV template, the export, file checks and the import preview rows.
 * Pure. The REAL row checks are done by the Edge Function csv-import-validate (supabase/functions/_shared/csv.ts):
 * the page sends the file there first and only goes on when it says ok. After that, rowsFromCsv() reads the same file
 * in the browser so the commit step receives EVERY row (the function returns only the first 50 for the preview).
 * The commit function (PLAN_P8-B 011) checks again against the database (categories, tax classes, SKUs, slugs).
 * One row per variant (colour + size); rows with the same product_slug are one product. Import creates NEW products only.
 */
export const REQUIRED_COLUMNS = ['product_slug', 'product_name', 'category_slug', 'base_price', 'color', 'size', 'sku', 'on_hand'];
export const OPTIONAL_COLUMNS = ['description', 'sale_price', 'sale_start', 'sale_end', 'tax_class', 'fit', 'status'];
export const COLUMNS = [...REQUIRED_COLUMNS, ...OPTIONAL_COLUMNS];
export const MAX_CSV_BYTES = 1000000;
export const MAX_DATA_ROWS = 2000;

/** Reads CSV text into rows of text (BOM, quotes, "" inside quotes, line breaks inside quotes, CRLF). Same rules as csv.ts. */
export function parseCsv(input) {
  const text = String(input ?? '');
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  while (i < body.length) {
    const ch = body[i];
    if (inQuotes) {
      if (ch === '"') {
        if (body[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
      } else field += ch;
      i += 1;
      continue;
    }
    if (ch === '"' && field === '') inQuotes = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch !== '\r') field += ch;
    i += 1;
  }
  if (inQuotes) throw new Error('A quoted value is never closed (a missing closing quote).');
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** "499.5" -> 49950; null when not a price with at most 2 decimals. */
function rupeesToMinor(value) {
  const m = /^([0-9]{1,9})(?:\.([0-9]{1,2}))?$/.exec(String(value ?? '').trim());
  return m ? Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0') || 0) : null;
}

/**
 * The file the person chose. @param {{ name?: string, size?: number }} file
 * @returns {string} an error message, or '' when fine
 */
export function checkCsvFile(file) {
  if (!file || !/\.csv$/i.test(file.name || '')) return 'Choose a file that ends in .csv.';
  if (!Number.isFinite(file.size) || file.size <= 0) return 'This file is empty.';
  if (file.size > MAX_CSV_BYTES) return 'The file is too large. Please split it into smaller files.';
  return '';
}

function cell(value) {
  let text = String(value ?? '');
  // text that starts like a formula could run when the export is opened in a spreadsheet: mark it as plain text
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function line(values) {
  return values.map(cell).join(',');
}

const SAMPLE_ROWS = [
  ['sample-linen-shirt', 'Sample linen shirt', 'shirts', '1299', 'Navy', 'M', 'SAMPLE-SHIRT-NAVY-M', '10', 'Soft linen shirt.', '999', '2026-12-01', '2026-12-10', 'apparel_5', 'Regular', 'draft'],
  ['sample-linen-shirt', 'Sample linen shirt', 'shirts', '1299', 'Navy', 'L', 'SAMPLE-SHIRT-NAVY-L', '5', 'Soft linen shirt.', '999', '2026-12-01', '2026-12-10', 'apparel_5', 'Regular', 'draft'],
];

/** The empty template: the header and two sample rows (one product, two sizes). Prices are in rupees. */
export function templateCsv() {
  return `${[line(COLUMNS), ...SAMPLE_ROWS.map(line)].join('\r\n')}\r\n`;
}

/** Sale dates are written as plain dates in India time. */
function dateOnly(iso) {
  const t = iso ? new Date(iso) : null;
  if (!t || Number.isNaN(t.getTime())) return '';
  return t.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function rupees(minor) {
  return Number.isInteger(minor) && minor >= 0 ? `${Math.floor(minor / 100)}.${String(minor % 100).padStart(2, '0')}` : '';
}

/**
 * Export text in the same layout as the template (one row per variant).
 * @param {Array<{ slug: string, name: string, category_slug?: string, description_md?: string|null, base_price_minor: number,
 *   sale_price_minor?: number|null, sale_start?: string|null, sale_end?: string|null, tax_class_code?: string|null,
 *   fit?: string|null, status?: string, variants?: Array<{ color: string, size: string, sku: string, on_hand?: number }> }>} items
 */
export function exportCsv(items) {
  const lines = [line(COLUMNS)];
  for (const p of items || []) {
    for (const v of p.variants || []) {
      lines.push(line([
        p.slug, p.name, p.category_slug || '', rupees(p.base_price_minor), v.color, v.size, v.sku, v.on_hand ?? 0,
        p.description_md || '', p.sale_price_minor === null || p.sale_price_minor === undefined ? '' : rupees(p.sale_price_minor), dateOnly(p.sale_start), dateOnly(p.sale_end),
        p.tax_class_code || '', p.fit || '', p.status || 'draft',
      ]));
    }
  }
  return `${lines.join('\r\n')}\r\n`;
}

/**
 * Reads a file that the server check already approved into rows for the commit step (all rows, no 50-row limit).
 * Same keys as the server's rows. Nothing is invented: a value that cannot be read becomes null and the database refuses it.
 * @returns {Array<object>}
 */
export function rowsFromCsv(text) {
  const table = parseCsv(text);
  if (table.length < 2) return [];
  const header = table[0].map((h) => h.trim().toLowerCase());
  const at = (name) => header.indexOf(name);
  return table
    .slice(1)
    .map((cells, i) => ({ row: i + 2, cells }))
    .filter((r) => r.cells.some((c) => c.trim() !== ''))
    .map(({ row, cells }) => {
      const get = (name) => (at(name) < 0 ? '' : String(cells[at(name)] ?? '').trim());
      const sale = get('sale_price');
      const onHand = get('on_hand');
      return {
        row,
        product_slug: get('product_slug'),
        product_name: get('product_name'),
        category_slug: get('category_slug'),
        description: get('description') || null,
        base_price_minor: rupeesToMinor(get('base_price')),
        sale_price_minor: sale === '' ? null : rupeesToMinor(sale),
        sale_start: get('sale_start') || null,
        sale_end: get('sale_end') || null,
        tax_class: get('tax_class') || null,
        fit: get('fit') || null,
        status: (get('status') || 'draft').toLowerCase(),
        color: get('color'),
        size: get('size'),
        sku: get('sku'),
        on_hand: /^[0-9]{1,7}$/.test(onHand) ? Number(onHand) : null,
      };
    });
}

/** Groups preview rows (one per variant) into products for the preview table. */
export function groupByProduct(rows) {
  const map = new Map();
  for (const r of rows || []) {
    if (!map.has(r.product_slug)) {
      map.set(r.product_slug, {
        slug: r.product_slug, name: r.product_name, category_slug: r.category_slug, status: r.status,
        base_price_minor: r.base_price_minor, sale_price_minor: r.sale_price_minor, tax_class: r.tax_class, variants: [],
      });
    }
    map.get(r.product_slug).variants.push({ row: r.row, color: r.color, size: r.size, sku: r.sku, on_hand: r.on_hand });
  }
  return [...map.values()];
}

/** One problem as a sentence: "Row 5 (sku): message". */
export function issueText(issue) {
  const where = issue.row ? `Row ${issue.row}${issue.field ? ` (${issue.field})` : ''}` : issue.field ? `Column ${issue.field}` : 'File';
  return `${where}: ${issue.message}`;
}

/** @param {{ ok: boolean, products: number, variants: number, errors: object[], truncated?: boolean }} check */
export function summaryText(check) {
  const products = `${check.products} product${check.products === 1 ? '' : 's'}`;
  const variants = `${check.variants} size${check.variants === 1 ? '' : 's'}`;
  if (check.ok) return `The file looks good: ${products}, ${variants}. Nothing is saved until you confirm.`;
  const n = check.errors.length;
  return `${n}${check.truncated ? '+' : ''} problem${n === 1 ? '' : 's'} found. Nothing was imported. Fix the file and choose it again.`;
}

// END OF FILE
