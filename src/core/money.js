/**
 * money.js  -  money helper (decision D05).
 * ALL money is an integer number of PAISE ("minor units"). 1 rupee = 100 paise. Currency: INR.
 * Never store or add rupees as decimals. Use these helpers.
 *
 * IMPORTANT: the browser only DISPLAYS money. Totals, discounts, tax and shipping are decided
 * by the database function quote_cart (PART 3.4). Do not re-implement pricing rules here.
 */

export const CURRENCY = 'INR';
export const LOCALE = 'en-IN';

const wholeFormat = new Intl.NumberFormat(LOCALE, {
  style: 'currency',
  currency: CURRENCY,
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});
const fractionFormat = new Intl.NumberFormat(LOCALE, {
  style: 'currency',
  currency: CURRENCY,
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** True when the value is a whole number of paise that JavaScript can hold exactly. */
export function isMinor(value) {
  return Number.isSafeInteger(value);
}

function assertMinor(value, label = 'amount') {
  if (!isMinor(value)) {
    throw new TypeError(`Money ${label} must be an integer number of paise, got: ${String(value)}`);
  }
  return value;
}

/**
 * Format paise for display, e.g. 129900 -> "₹1,299", 129950 -> "₹1,299.50".
 * Whole-rupee amounts hide the ".00".
 * @param {number} minor integer paise
 * @param {{ fractions?: 'auto'|'always'|'never' }} [options]
 */
export function formatMoney(minor, { fractions = 'auto' } = {}) {
  assertMinor(minor);
  const hasPaise = minor % 100 !== 0;
  const useFractions = fractions === 'always' || (fractions === 'auto' && hasPaise);
  if (fractions === 'never') return wholeFormat.format(Math.trunc(minor / 100));
  return (useFractions ? fractionFormat : wholeFormat).format(minor / 100);
}

/**
 * Read text a person typed ("₹1,299.50", "1299.5", "1299") into integer paise.
 * Returns null when the text is not a valid non-negative amount with at most 2 decimals.
 * @param {string} text
 * @returns {number|null}
 */
export function parseMoney(text) {
  if (typeof text !== 'string') return null;
  const cleaned = text
    .trim()
    .replace(/^(?:₹|INR|Rs\.?)\s*/i, '')
    .replace(/[,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [rupees, paise = ''] = cleaned.split('.');
  const minor = Number(rupees) * 100 + Number(paise.padEnd(2, '0'));
  return Number.isSafeInteger(minor) ? minor : null;
}

export function add(a, b) {
  return assertMinor(assertMinor(a, 'left') + assertMinor(b, 'right'), 'sum');
}

export function subtract(a, b) {
  return assertMinor(assertMinor(a, 'left') - assertMinor(b, 'right'), 'difference');
}

export function sum(values) {
  return values.reduce((total, value) => add(total, value), 0);
}

/** unit price (paise) x whole-number quantity */
export function multiply(minor, quantity) {
  assertMinor(minor);
  if (!Number.isInteger(quantity) || quantity < 0) {
    throw new TypeError(`Quantity must be a whole number >= 0, got: ${String(quantity)}`);
  }
  return assertMinor(minor * quantity, 'product');
}

/**
 * Whole-number "percent off" label for DISPLAY only (e.g. "20% off"). Rounded down so a label
 * never overstates a discount. Returns 0 when there is no real saving.
 */
export function discountPercent(compareAtMinor, priceMinor) {
  assertMinor(compareAtMinor, 'compare-at price');
  assertMinor(priceMinor, 'price');
  if (compareAtMinor <= 0 || priceMinor < 0 || priceMinor >= compareAtMinor) return 0;
  return Math.floor(((compareAtMinor - priceMinor) * 100) / compareAtMinor);
}
