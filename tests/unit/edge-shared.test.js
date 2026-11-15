// Unit tests for the shared Edge Function code: crypto, errors, validation and the CSV import check.
// These files are TypeScript but contain no Deno-only calls, so Vitest can import them directly.
import { describe, it, expect, vi } from 'vitest';
import { sha256Hex, hmacSha256Hex, timingSafeEqual, randomToken, isTokenShape, hashToken } from '../../supabase/functions/_shared/crypto.ts';
import { AppError, ERROR_STATUS, isAppError, toErrorBody, fromDbError, toAppError, logError } from '../../supabase/functions/_shared/errors.ts';
import {
  isUuid,
  isEmail,
  normalizePhone,
  isPin,
  asObject,
  parseText,
  parseUuid,
  parseEmail,
  parsePhone,
  parsePin,
  parseItems,
  parseAddress,
  parseCoupon,
  parseShippingMethod,
  parsePaymentMethod,
  parseOptionalMinor,
  parseOrderNumber,
  parseAccessToken,
  parseRazorpayId,
} from '../../supabase/functions/_shared/validate.ts';
import { parseCsv, rupeesToMinor, isIsoDate, validateProductCsv, CsvParseError, MAX_DATA_ROWS } from '../../supabase/functions/_shared/csv.ts';

const UUID_A = '11111111-1111-4111-8111-111111111111';
const UUID_B = '22222222-2222-4222-8222-222222222222';

/** Runs fn and returns the AppError it threw (fails the test if nothing was thrown). */
function thrown(fn) {
  try {
    fn();
  } catch (e) {
    return e;
  }
  throw new Error('Expected the function to throw, but it did not.');
}

describe('crypto', () => {
  it('sha256Hex matches the known value for "abc"', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('hmacSha256Hex matches the published test vector', async () => {
    expect(await hmacSha256Hex('key', 'The quick brown fox jumps over the lazy dog')).toBe(
      'f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8',
    );
  });

  it('hmacSha256Hex changes when the secret or the message changes', async () => {
    const a = await hmacSha256Hex('secret', 'order_1|pay_1');
    expect(await hmacSha256Hex('secret2', 'order_1|pay_1')).not.toBe(a);
    expect(await hmacSha256Hex('secret', 'order_1|pay_2')).not.toBe(a);
  });

  it('timingSafeEqual compares correctly', () => {
    expect(timingSafeEqual('abc', 'abc')).toBe(true);
    expect(timingSafeEqual('abc', 'abd')).toBe(false);
    expect(timingSafeEqual('abc', 'abcd')).toBe(false);
    expect(timingSafeEqual('', '')).toBe(true);
    expect(timingSafeEqual('', 'a')).toBe(false);
  });

  it('randomToken gives 43 URL-safe characters and is different each time', () => {
    const a = randomToken();
    const b = randomToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
  });

  it('randomToken length follows the byte length', () => {
    expect(randomToken(16)).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });

  it('isTokenShape accepts real tokens only', () => {
    expect(isTokenShape(randomToken())).toBe(true);
    expect(isTokenShape('short')).toBe(false);
    expect(isTokenShape('a'.repeat(43) + '!')).toBe(false);
    expect(isTokenShape(null)).toBe(false);
    expect(isTokenShape(12345)).toBe(false);
  });

  it('hashToken is a 64-character hex hash and is repeatable', async () => {
    const token = randomToken();
    const h = await hashToken(token);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(await hashToken(token)).toBe(h);
    expect(h).not.toBe(token);
  });
});

describe('errors', () => {
  it('AppError uses the code, the standard status and a default message', () => {
    const e = new AppError('OUT_OF_STOCK');
    expect(e.code).toBe('OUT_OF_STOCK');
    expect(e.status).toBe(409);
    expect(e.message.length > 0).toBe(true);
    expect(isAppError(e)).toBe(true);
    expect(isAppError(new Error('x'))).toBe(false);
  });

  it('every code has a status between 400 and 599', () => {
    for (const [code, status] of Object.entries(ERROR_STATUS)) {
      expect(status >= 400 && status <= 599).toBe(true);
      expect(new AppError(code).status).toBe(status);
    }
  });

  it('an unknown code becomes SERVER_ERROR', () => {
    const e = new AppError('NOT_A_REAL_CODE');
    expect(e.code).toBe('SERVER_ERROR');
    expect(e.status).toBe(500);
  });

  it('toErrorBody has the standard shape and leaves out empty details', () => {
    expect(toErrorBody(new AppError('FORBIDDEN'))).toEqual({ error: { code: 'FORBIDDEN', message: new AppError('FORBIDDEN').message } });
    const withDetails = toErrorBody(new AppError('VALIDATION_FAILED', 'Bad.', { field: 'email' }));
    expect(withDetails.error.details).toEqual({ field: 'email' });
    expect(toErrorBody(new AppError('VALIDATION_FAILED', 'Bad.', {})).error.details).toBe(undefined);
  });

  it('fromDbError reads "CODE: text" messages from our SQL functions', () => {
    const e = fromDbError({ message: 'OUT_OF_STOCK: 11111111-1111-4111-8111-111111111111' });
    expect(e.code).toBe('OUT_OF_STOCK');
    expect(e.status).toBe(409);
  });

  it('fromDbError passes plain sentences only for VALIDATION_FAILED, FORBIDDEN and NOT_FOUND', () => {
    expect(fromDbError({ message: 'VALIDATION_FAILED: Quantity must be at least 1.' }).message).toBe('Quantity must be at least 1.');
    // Same text on a different code is NOT passed on: the standard message is used.
    expect(fromDbError({ message: 'OUT_OF_STOCK: Quantity must be at least 1.' }).message).toBe(new AppError('OUT_OF_STOCK').message);
  });

  it('fromDbError never passes on text that looks like SQL or a raw database message', () => {
    const e = fromDbError({ message: 'VALIDATION_FAILED: duplicate key value violates "orders_pkey"; select * from x' });
    expect(e.code).toBe('VALIDATION_FAILED');
    expect(e.message).toBe(new AppError('VALIDATION_FAILED').message);
  });

  it('fromDbError maps RESERVATION_EXPIRED and SETUP_REQUIRED', () => {
    const r = fromDbError({ message: 'RESERVATION_EXPIRED: x' });
    expect(r.code).toBe('OUT_OF_STOCK');
    expect(r.details).toEqual({ reason: 'reservation_expired' });
    expect(fromDbError({ message: 'SETUP_REQUIRED: seller_state' }).code).toBe('CONFIG_MISSING');
  });

  it('fromDbError keeps only the safe detail keys', () => {
    const e = fromDbError({
      message: 'OUT_OF_STOCK: x',
      details: JSON.stringify({ variant_id: UUID_A, available: 2, requested: 5, secret: 'leak', sql: 'select 1' }),
    });
    expect(e.details).toEqual({ variant_id: UUID_A, available: 2, requested: 5 });
  });

  it('fromDbError turns unknown or odd input into a generic SERVER_ERROR', () => {
    expect(fromDbError({ message: 'something raw from postgres' }).code).toBe('SERVER_ERROR');
    expect(fromDbError({ message: 'MADE_UP_CODE: hi' }).code).toBe('SERVER_ERROR');
    expect(fromDbError(null).code).toBe('SERVER_ERROR');
    expect(fromDbError('text').code).toBe('SERVER_ERROR');
    expect(fromDbError({ message: 'OUT_OF_STOCK: x', details: 'not json' }).code).toBe('OUT_OF_STOCK');
  });

  it('toAppError keeps AppErrors and hides everything else', () => {
    const own = new AppError('NOT_FOUND');
    expect(toAppError(own)).toBe(own);
    const other = toAppError(new Error('secret database text'));
    expect(other.code).toBe('SERVER_ERROR');
    expect(other.message.includes('secret')).toBe(false);
    expect(toAppError(new DOMException('slow', 'TimeoutError')).code).toBe('NETWORK');
  });

  it('logError writes one JSON line and never the request body', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    logError('req-1', 'create-order', new Error('boom'));
    expect(spy).toHaveBeenCalledTimes(1);
    const line = JSON.parse(spy.mock.calls[0][0]);
    expect(line.requestId).toBe('req-1');
    expect(line.where).toBe('create-order');
    expect(line.message).toBe('boom');
    spy.mockRestore();
  });
});

describe('validate: simple checks', () => {
  it('isUuid', () => {
    expect(isUuid(UUID_A)).toBe(true);
    expect(isUuid(UUID_A.toUpperCase())).toBe(true);
    expect(isUuid('not-a-uuid')).toBe(false);
    expect(isUuid(null)).toBe(false);
  });

  it('isEmail', () => {
    expect(isEmail('a@b.in')).toBe(true);
    expect(isEmail('a b@c.in')).toBe(false);
    expect(isEmail('a@b')).toBe(false);
    expect(isEmail('a@b.c')).toBe(false);
    expect(isEmail('a'.repeat(250) + '@b.in')).toBe(false);
    expect(isEmail(5)).toBe(false);
  });

  it('normalizePhone accepts Indian mobile formats', () => {
    expect(normalizePhone('9876543210')).toBe('9876543210');
    expect(normalizePhone('+91 98765-43210')).toBe('9876543210');
    expect(normalizePhone('919876543210')).toBe('9876543210');
    expect(normalizePhone('09876543210')).toBe('9876543210');
    expect(normalizePhone('(98765) 43210')).toBe('9876543210');
  });

  it('normalizePhone rejects bad numbers', () => {
    expect(normalizePhone('1234567890')).toBe(null);
    expect(normalizePhone('98765')).toBe(null);
    expect(normalizePhone('abcdefghij')).toBe(null);
    expect(normalizePhone(9876543210)).toBe(null);
    expect(normalizePhone(null)).toBe(null);
  });

  it('isPin', () => {
    expect(isPin('141401')).toBe(true);
    expect(isPin('041401')).toBe(false);
    expect(isPin('14140')).toBe(false);
    expect(isPin('1414011')).toBe(false);
    expect(isPin(141401)).toBe(false);
  });

  it('asObject rejects arrays, null and text', () => {
    expect(asObject({ a: 1 })).toEqual({ a: 1 });
    expect(thrown(() => asObject([])).code).toBe('VALIDATION_FAILED');
    expect(thrown(() => asObject(null)).code).toBe('VALIDATION_FAILED');
    expect(thrown(() => asObject('x')).code).toBe('VALIDATION_FAILED');
  });
});

describe('validate: parse functions', () => {
  it('parseText trims and removes control characters', () => {
    expect(parseText('  hello\u0000 world \n', 'name')).toBe('hello world');
  });

  it('parseText: required, optional, length and type', () => {
    expect(thrown(() => parseText('', 'name')).details).toEqual({ field: 'name' });
    expect(thrown(() => parseText(undefined, 'name')).code).toBe('VALIDATION_FAILED');
    expect(thrown(() => parseText(5, 'name')).code).toBe('VALIDATION_FAILED');
    expect(thrown(() => parseText('   ', 'name')).code).toBe('VALIDATION_FAILED');
    expect(thrown(() => parseText('abcdef', 'name', { max: 5 })).code).toBe('VALIDATION_FAILED');
    expect(thrown(() => parseText('a', 'name', { min: 2 })).code).toBe('VALIDATION_FAILED');
    expect(parseText(undefined, 'note', { optional: true })).toBe(null);
    expect(parseText('   ', 'note', { optional: true })).toBe(null);
    expect(parseText(null, 'note', { optional: true })).toBe(null);
  });

  it('parseUuid lower-cases and rejects bad ids', () => {
    expect(parseUuid(UUID_A.toUpperCase(), 'id')).toBe(UUID_A);
    expect(thrown(() => parseUuid('nope', 'variant_id')).details).toEqual({ field: 'variant_id' });
  });

  it('parseEmail trims, lower-cases and rejects bad input', () => {
    expect(parseEmail('  Asha@Example.COM ')).toBe('asha@example.com');
    expect(thrown(() => parseEmail('nope')).code).toBe('VALIDATION_FAILED');
    expect(thrown(() => parseEmail(undefined)).code).toBe('VALIDATION_FAILED');
  });

  it('parsePhone and parsePin', () => {
    expect(parsePhone('+91 98765 43210')).toBe('9876543210');
    expect(thrown(() => parsePhone('123')).details).toEqual({ field: 'phone' });
    expect(parsePin(' 141401 ')).toBe('141401');
    expect(thrown(() => parsePin('12')).details).toEqual({ field: 'pincode' });
  });

  it('parseItems merges duplicate variants and drops other keys such as price', () => {
    const items = parseItems([
      { variant_id: UUID_A, quantity: 1, price: 1 },
      { variant_id: UUID_B, quantity: 2 },
      { variant_id: UUID_A.toUpperCase(), quantity: 3 },
    ]);
    expect(items).toEqual([
      { variant_id: UUID_A, quantity: 4 },
      { variant_id: UUID_B, quantity: 2 },
    ]);
  });

  it('parseItems rejects empty carts, too many lines and bad quantities', () => {
    expect(thrown(() => parseItems([])).code).toBe('VALIDATION_FAILED');
    expect(thrown(() => parseItems(undefined)).code).toBe('VALIDATION_FAILED');
    const many = Array.from({ length: 51 }, (_, i) => ({ variant_id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, quantity: 1 }));
    expect(thrown(() => parseItems(many)).code).toBe('VALIDATION_FAILED');
    for (const q of [0, -1, 1.5, 100, '2', null]) {
      expect(thrown(() => parseItems([{ variant_id: UUID_A, quantity: q }])).details).toEqual({ field: 'quantity' });
    }
    expect(thrown(() => parseItems([{ variant_id: 'bad', quantity: 1 }])).details).toEqual({ field: 'variant_id' });
    expect(thrown(() => parseItems([null])).code).toBe('VALIDATION_FAILED');
  });

  it('parseItems rejects a merged quantity above 99', () => {
    const e = thrown(() =>
      parseItems([
        { variant_id: UUID_A, quantity: 60 },
        { variant_id: UUID_A, quantity: 60 },
      ]),
    );
    expect(e.code).toBe('VALIDATION_FAILED');
  });

  const goodAddress = {
    full_name: ' Asha Kaur ',
    phone: '+91 98765 43210',
    line1: '12 Mall Road',
    city: 'Khanna',
    state: 'Punjab',
    pincode: '141401',
    is_admin: true,
  };

  it('parseAddress keeps only the allowed keys and cleans values', () => {
    const a = parseAddress(goodAddress);
    expect(a).toEqual({
      full_name: 'Asha Kaur',
      phone: '9876543210',
      line1: '12 Mall Road',
      line2: null,
      landmark: null,
      city: 'Khanna',
      state: 'Punjab',
      pincode: '141401',
    });
    expect('is_admin' in a).toBe(false);
  });

  it('parseAddress names the failing field', () => {
    expect(thrown(() => parseAddress({ ...goodAddress, pincode: 'abc' })).details).toEqual({ field: 'pincode' });
    expect(thrown(() => parseAddress({ ...goodAddress, city: '' })).details).toEqual({ field: 'city' });
    expect(thrown(() => parseAddress('x')).code).toBe('VALIDATION_FAILED');
  });

  it('parseCoupon', () => {
    expect(parseCoupon(undefined)).toBe(null);
    expect(parseCoupon(null)).toBe(null);
    expect(parseCoupon('   ')).toBe(null);
    expect(parseCoupon(' SAVE-10 ')).toBe('SAVE-10');
    expect(thrown(() => parseCoupon('a b')).code).toBe('VALIDATION_FAILED');
    expect(thrown(() => parseCoupon('ab')).code).toBe('VALIDATION_FAILED');
    expect(thrown(() => parseCoupon(5)).code).toBe('VALIDATION_FAILED');
  });

  it('parseShippingMethod and parsePaymentMethod', () => {
    expect(parseShippingMethod(undefined)).toBe('standard');
    expect(parseShippingMethod('')).toBe('standard');
    expect(parseShippingMethod('express')).toBe('express');
    expect(thrown(() => parseShippingMethod('teleport')).code).toBe('VALIDATION_FAILED');
    expect(parsePaymentMethod('online')).toBe('online');
    expect(parsePaymentMethod('cod')).toBe('cod');
    expect(thrown(() => parsePaymentMethod('cash')).code).toBe('VALIDATION_FAILED');
    expect(thrown(() => parsePaymentMethod(undefined)).code).toBe('VALIDATION_FAILED');
  });

  it('parseOptionalMinor', () => {
    expect(parseOptionalMinor(undefined, 'total')).toBe(null);
    expect(parseOptionalMinor(null, 'total')).toBe(null);
    expect(parseOptionalMinor(0, 'total')).toBe(0);
    expect(parseOptionalMinor(49900, 'total')).toBe(49900);
    for (const bad of [-1, 1.5, '100', Number.NaN, Infinity, 2 ** 60]) {
      expect(thrown(() => parseOptionalMinor(bad, 'total')).details).toEqual({ field: 'total' });
    }
  });

  it('parseOrderNumber upper-cases and rejects odd characters', () => {
    expect(parseOrderNumber(' sf-100001 ')).toBe('SF-100001');
    expect(thrown(() => parseOrderNumber('sf 100001')).code).toBe('VALIDATION_FAILED');
    expect(thrown(() => parseOrderNumber('x')).code).toBe('VALIDATION_FAILED');
    expect(thrown(() => parseOrderNumber(undefined)).code).toBe('VALIDATION_FAILED');
  });

  it('parseAccessToken', () => {
    const token = randomToken();
    expect(parseAccessToken(token)).toBe(token);
    expect(parseAccessToken(undefined)).toBe(null);
    expect(parseAccessToken('')).toBe(null);
    expect(thrown(() => parseAccessToken('short')).code).toBe('VALIDATION_FAILED');
    expect(thrown(() => parseAccessToken(12345)).code).toBe('VALIDATION_FAILED');
  });

  it('parseRazorpayId checks the prefix', () => {
    expect(parseRazorpayId('order_Abc12345XYZ', 'order', 'razorpay_order_id')).toBe('order_Abc12345XYZ');
    expect(parseRazorpayId('pay_Abc12345XYZ', 'pay', 'razorpay_payment_id')).toBe('pay_Abc12345XYZ');
    expect(thrown(() => parseRazorpayId('pay_Abc12345XYZ', 'order', 'razorpay_order_id')).code).toBe('VALIDATION_FAILED');
    expect(thrown(() => parseRazorpayId('order_x', 'order', 'razorpay_order_id')).code).toBe('VALIDATION_FAILED');
    expect(thrown(() => parseRazorpayId('order_abc12345; drop', 'order', 'razorpay_order_id')).code).toBe('VALIDATION_FAILED');
    expect(thrown(() => parseRazorpayId(5, 'order', 'razorpay_order_id')).code).toBe('VALIDATION_FAILED');
  });
});

describe('csv: reader', () => {
  it('reads simple rows, CRLF and a missing final newline', () => {
    expect(parseCsv('a,b\r\n1,2\r\n3,4')).toEqual([
      ['a', 'b'],
      ['1', '2'],
      ['3', '4'],
    ]);
  });

  it('removes a BOM', () => {
    expect(parseCsv('\ufeffa,b\n1,2\n')[0]).toEqual(['a', 'b']);
  });

  it('handles quotes, commas, "" and line breaks inside quotes', () => {
    const rows = parseCsv('a,b\n"x, y","He said ""hi"""\n"line1\nline2",z\n');
    expect(rows[1]).toEqual(['x, y', 'He said "hi"']);
    expect(rows[2]).toEqual(['line1\nline2', 'z']);
  });

  it('keeps empty cells', () => {
    expect(parseCsv('a,,c\n')).toEqual([['a', '', 'c']]);
  });

  it('throws CsvParseError for an unclosed quote', () => {
    expect(() => parseCsv('a,b\n"oops,1\n')).toThrow(CsvParseError);
  });

  it('returns no rows for empty text', () => {
    expect(parseCsv('')).toEqual([]);
  });
});

describe('csv: prices and dates', () => {
  it('rupeesToMinor turns rupees into paise exactly', () => {
    expect(rupeesToMinor('499')).toBe(49900);
    expect(rupeesToMinor('499.5')).toBe(49950);
    expect(rupeesToMinor('499.50')).toBe(49950);
    expect(rupeesToMinor('0.07')).toBe(7);
    expect(rupeesToMinor('1999.99')).toBe(199999);
    expect(rupeesToMinor(' 10 ')).toBe(1000);
  });

  it('rupeesToMinor rejects bad prices', () => {
    for (const bad of ['', 'abc', '-5', '1.234', '1,000', '1e3', '₹499', '.5', '5.']) {
      expect(rupeesToMinor(bad)).toBe(null);
    }
  });

  it('isIsoDate accepts real dates only', () => {
    expect(isIsoDate('2026-11-01')).toBe(true);
    expect(isIsoDate('2028-02-29')).toBe(true);
    expect(isIsoDate('2026-02-29')).toBe(false);
    expect(isIsoDate('2026-13-01')).toBe(false);
    expect(isIsoDate('01-11-2026')).toBe(false);
    expect(isIsoDate('2026-1-1')).toBe(false);
  });
});

describe('csv: validateProductCsv', () => {
  const HEADER = 'product_slug,product_name,category_slug,base_price,color,size,sku,on_hand,sale_price,sale_start,sale_end,tax_class,status';
  const good = (extra = '') =>
    [
      HEADER,
      'linen-shirt,Linen Shirt,shirts,1499,Blue,M,LS-BLU-M,10,1199,2026-12-01,2026-12-31,apparel,published',
      'linen-shirt,Linen Shirt,shirts,1499,Blue,L,LS-BLU-L,5,1199,2026-12-01,2026-12-31,apparel,published',
      'wool-scarf,Wool Scarf,accessories,799.50,Grey,One,WS-GRY,3,,,,apparel,draft',
      extra,
    ]
      .filter(Boolean)
      .join('\n');

  const messages = (check) => check.errors.map((e) => `${e.row}:${e.field}`);

  it('accepts a good file and counts products and variants', () => {
    const c = validateProductCsv(good());
    expect(c.errors).toEqual([]);
    expect(c.ok).toBe(true);
    expect(c.rows_read).toBe(3);
    expect(c.products).toBe(2);
    expect(c.variants).toBe(3);
    expect(c.truncated).toBe(false);
    expect(c.preview).toHaveLength(3);
  });

  it('turns prices into paise and fills defaults', () => {
    const c = validateProductCsv(good());
    expect(c.preview[0].base_price_minor).toBe(149900);
    expect(c.preview[0].sale_price_minor).toBe(119900);
    expect(c.preview[2].base_price_minor).toBe(79950);
    expect(c.preview[2].sale_price_minor).toBe(null);
    expect(c.preview[2].sale_start).toBe(null);
    expect(c.preview[2].status).toBe('draft');
  });

  it('header names are case-insensitive and a BOM is ignored', () => {
    const text = '\ufeff' + good().replace(HEADER, HEADER.toUpperCase());
    expect(validateProductCsv(text).ok).toBe(true);
  });

  it('optional columns may be left out; status then defaults to draft and a tax_class warning appears', () => {
    const text = ['product_slug,product_name,category_slug,base_price,color,size,sku,on_hand', 'a-b,A B,cat,100,Red,S,AB-1,1'].join('\n');
    const c = validateProductCsv(text);
    expect(c.ok).toBe(true);
    expect(c.preview[0].status).toBe('draft');
    expect(c.warnings.some((w) => w.field === 'tax_class')).toBe(true);
  });

  it('rejects an empty file, a header-only file and an unclosed quote', () => {
    expect(validateProductCsv('').ok).toBe(false);
    expect(validateProductCsv('').errors[0].message).toBe('The file is empty.');
    const headerOnly = validateProductCsv(HEADER + '\n');
    expect(headerOnly.ok).toBe(false);
    expect(headerOnly.errors[0].message).toBe('The file has a header but no product rows.');
    const bad = validateProductCsv(HEADER + '\n"a,b');
    expect(bad.ok).toBe(false);
    expect(bad.errors[0].row).toBe(null);
  });

  it('reports missing required columns and duplicate columns', () => {
    const missing = validateProductCsv('product_slug,product_name\nx,y');
    expect(missing.ok).toBe(false);
    expect(missing.errors.some((e) => e.field === 'sku')).toBe(true);
    const dup = validateProductCsv(HEADER + ',sku\n');
    expect(dup.errors.some((e) => e.message.includes('appears twice'))).toBe(true);
  });

  it('warns about unknown columns but still passes', () => {
    const c = validateProductCsv(good().replace(HEADER, HEADER + ',mystery').replace(/\n/g, ',x\n').replace(/,x\n$/, '\n'));
    expect(c.warnings.some((w) => w.field === 'mystery')).toBe(true);
  });

  it('checks each field and names the row (header is row 1)', () => {
    const cases = [
      ['Bad Slug,Name,cat,100,Red,S,SKU-1,1', '2:product_slug'],
      ['ok,Name,Bad Cat,100,Red,S,SKU-1,1', '2:category_slug'],
      ['ok,Name,cat,0,Red,S,SKU-1,1', '2:base_price'],
      ['ok,Name,cat,abc,Red,S,SKU-1,1', '2:base_price'],
      ['ok,Name,cat,100,Red,S,x,1', '2:sku'],
      ['ok,Name,cat,100,Red,S,SKU-1,-1', '2:on_hand'],
      ['ok,Name,cat,100,Red,S,SKU-1,1.5', '2:on_hand'],
      ['ok,,cat,100,Red,S,SKU-1,1', '2:product_name'],
      ['ok,Name,cat,100,,S,SKU-1,1', '2:color'],
      ['ok,Name,cat,100,Red,,SKU-1,1', '2:size'],
    ];
    for (const [line, expected] of cases) {
      const c = validateProductCsv('product_slug,product_name,category_slug,base_price,color,size,sku,on_hand\n' + line);
      expect(c.ok).toBe(false);
      expect(messages(c)).toContain(expected);
    }
  });

  it('checks sale price, dates and status', () => {
    const base = 'x,Name,cat,100,Red,S,SKU-1,1';
    const run = (cols) => validateProductCsv('product_slug,product_name,category_slug,base_price,color,size,sku,on_hand,sale_price,sale_start,sale_end,status\n' + base + ',' + cols);
    expect(messages(run('100,,,'))).toContain('2:sale_price');
    expect(messages(run('150,,,'))).toContain('2:sale_price');
    expect(messages(run('50,2026-02-30,,'))).toContain('2:sale_start');
    expect(messages(run('50,,13-01-2026,'))).toContain('2:sale_end');
    expect(messages(run('50,2026-12-10,2026-12-01,'))).toContain('2:sale_end');
    expect(messages(run(',,,live'))).toContain('2:status');
    expect(run('50,2026-12-01,2026-12-10,Published').ok).toBe(true);
  });

  it('blocks text that starts with = + - or @ (spreadsheet formulas)', () => {
    for (const name of ['=SUM(A1)', '+91', '-cmd', '@home']) {
      const c = validateProductCsv('product_slug,product_name,category_slug,base_price,color,size,sku,on_hand\nx,"' + name + '",cat,100,Red,S,SKU-1,1');
      expect(messages(c)).toContain('2:product_name');
    }
  });

  it('blocks hidden control characters and over-long text', () => {
    const control = validateProductCsv('product_slug,product_name,category_slug,base_price,color,size,sku,on_hand\nx,"Bad\u0001Name",cat,100,Red,S,SKU-1,1');
    expect(messages(control)).toContain('2:product_name');
    const long = validateProductCsv('product_slug,product_name,category_slug,base_price,color,size,sku,on_hand\nx,' + 'a'.repeat(151) + ',cat,100,Red,S,SKU-1,1');
    expect(messages(long)).toContain('2:product_name');
  });

  it('finds duplicate SKUs (case-insensitive) and duplicate colour+size', () => {
    const dupSku = validateProductCsv(good('wool-scarf,Wool Scarf,accessories,799.50,Black,One,ls-blu-m,1,,,,apparel,draft'));
    expect(messages(dupSku)).toContain('5:sku');
    const dupVariant = validateProductCsv(good('wool-scarf,Wool Scarf,accessories,799.50,grey,ONE,WS-NEW,1,,,,apparel,draft'));
    expect(messages(dupVariant)).toContain('5:size');
  });

  it('rows of one product must agree', () => {
    const c = validateProductCsv(good('linen-shirt,Linen Shirt,shirts,1599,Blue,XL,LS-BLU-XL,2,1199,2026-12-01,2026-12-31,apparel,published'));
    expect(c.ok).toBe(false);
    expect(messages(c)).toContain('5:base_price_minor');
  });

  it('skips completely blank lines but keeps real row numbers', () => {
    const text = [HEADER, '', 'a-b,A B,cat,100,Red,S,AB-1,1,,,,apparel,draft', ',,,,,,,,,,,,', 'a-b,A B,cat,100,Red,M,AB-2,x,,,,apparel,draft'].join('\n');
    const c = validateProductCsv(text);
    expect(c.rows_read).toBe(2);
    expect(messages(c)).toContain('5:on_hand');
  });

  it('rejects files over the row limit', () => {
    const lines = [HEADER];
    for (let i = 0; i < MAX_DATA_ROWS + 1; i += 1) lines.push(`p-${i},P,cat,100,Red,S,SKU-${i},1,,,,apparel,draft`);
    const c = validateProductCsv(lines.join('\n'));
    expect(c.ok).toBe(false);
    expect(c.errors[0].message.includes('limit')).toBe(true);
  });

  it('lists at most 100 errors but still fails and says it was cut short', () => {
    const lines = [HEADER];
    for (let i = 0; i < 150; i += 1) lines.push(`BAD SLUG ${i},P,cat,100,Red,S,SKU-${i},1,,,,apparel,draft`);
    const c = validateProductCsv(lines.join('\n'));
    expect(c.ok).toBe(false);
    expect(c.errors).toHaveLength(100);
    expect(c.truncated).toBe(true);
  });

  it('the preview shows at most 50 rows', () => {
    const lines = [HEADER];
    for (let i = 0; i < 60; i += 1) lines.push(`p-${i},P,cat,100,Red,S,SKU-${i},1,,,,apparel,draft`);
    const c = validateProductCsv(lines.join('\n'));
    expect(c.ok).toBe(true);
    expect(c.variants).toBe(60);
    expect(c.preview).toHaveLength(50);
  });
});

// END OF FILE
