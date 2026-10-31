// npm run check:contrast
// Reads src/styles/tokens.css, resolves each colour pair from PART 2.5, computes the WCAG 2.x
// contrast ratio and FAILS (exit code 1) if any required pair is below its minimum.
// The computed numbers are authoritative; the "brief says" column is only the estimate in PART 2.5.
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve, dirname } from 'node:path';
import { loadTokens, resolveToken } from './tokens-parser.mjs';

/** REQUIRED pairs: exactly the table in PART 2.5. */
export const REQUIRED_PAIRS = [
  { fg: '--color-text', bg: '--color-bg', min: 4.5, brief: '~17:1', note: 'body text' },
  { fg: '--color-text-muted', bg: '--color-bg', min: 4.5, brief: '~5.2:1', note: 'muted text' },
  { fg: '--color-on-accent', bg: '--color-accent', min: 4.5, brief: '~8.5:1', note: 'button text' },
  { fg: '--color-accent', bg: '--color-bg', min: 4.5, brief: '~8:1', note: 'links' },
  { fg: '--color-error', bg: '--color-bg', min: 4.5, brief: '~6:1', note: 'error text' },
  { fg: '--color-success', bg: '--color-bg', min: 4.5, brief: '~5.5:1', note: 'success text' },
  { fg: '--color-warning', bg: '--color-bg', min: 4.5, brief: '~5.5:1', note: 'warning text' },
  {
    fg: '--color-sale',
    bg: '--color-surface',
    min: 4.5,
    brief: '~6:1',
    note: 'sale price on cards',
  },
  {
    fg: '--color-focus-ring',
    bg: '--color-bg',
    min: 3.0,
    brief: '~8:1',
    note: 'focus ring (non-text, 3:1)',
  },
];

/**
 * ADVISORY pairs: not in the brief. They are combinations the shell/components really use
 * (text on cards, text on soft status backgrounds). Reported, but they do not fail the script.
 */
export const ADVISORY_PAIRS = [
  { fg: '--color-text', bg: '--color-surface', min: 4.5, note: 'text on cards' },
  { fg: '--color-text-muted', bg: '--color-surface', min: 4.5, note: 'muted text on cards' },
  {
    fg: '--color-text-muted',
    bg: '--color-surface-alt',
    min: 4.5,
    note: 'muted text on alternate surface',
  },
  {
    fg: '--color-success',
    bg: '--color-surface-alt',
    min: 4.5,
    note: 'success text on alternate surface',
  },
  {
    fg: '--color-warning',
    bg: '--color-warning-soft',
    min: 4.5,
    note: 'warning text on soft warning background',
  },
  {
    fg: '--color-error',
    bg: '--color-error-soft',
    min: 4.5,
    note: 'error text on soft error background',
  },
  {
    fg: '--color-success',
    bg: '--color-success-soft',
    min: 4.5,
    note: 'success text on soft success background',
  },
  {
    fg: '--color-accent',
    bg: '--color-accent-soft',
    min: 4.5,
    note: 'accent text on soft accent background',
  },
];

/** "#RGB", "#RRGGBB" or "rgb(r g b)" / "rgb(r, g, b)" -> { r, g, b, a } (0-255, a 0-1) */
export function parseColor(text) {
  const value = String(text).trim();
  let m = value.match(/^#([0-9a-f]{3})$/i);
  if (m) {
    const [r, g, b] = m[1].split('').map((c) => parseInt(c + c, 16));
    return { r, g, b, a: 1 };
  }
  m = value.match(/^#([0-9a-f]{6})$/i);
  if (m) {
    return {
      r: parseInt(m[1].slice(0, 2), 16),
      g: parseInt(m[1].slice(2, 4), 16),
      b: parseInt(m[1].slice(4, 6), 16),
      a: 1,
    };
  }
  m = value.match(
    /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[/,]\s*([\d.]+%?))?\s*\)$/i
  );
  if (m) {
    let a = 1;
    if (m[4] !== undefined) a = m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a };
  }
  throw new Error(`Cannot read colour value: "${value}"`);
}

function channelToLinear(channel) {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance({ r, g, b }) {
  return 0.2126 * channelToLinear(r) + 0.7152 * channelToLinear(g) + 0.0722 * channelToLinear(b);
}

export function contrastRatio(foreground, background) {
  const l1 = relativeLuminance(foreground);
  const l2 = relativeLuminance(background);
  const [light, dark] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return (light + 0.05) / (dark + 0.05);
}

/** Evaluate a list of pairs against a token map. */
export function evaluatePairs(pairs, tokens) {
  return pairs.map((pair) => {
    const fgRaw = resolveToken(pair.fg, tokens);
    const bgRaw = resolveToken(pair.bg, tokens);
    const fg = parseColor(fgRaw);
    const bg = parseColor(bgRaw);
    if (fg.a !== 1 || bg.a !== 1)
      throw new Error(`${pair.fg} / ${pair.bg}: transparent colours are not supported here`);
    const ratio = contrastRatio(fg, bg);
    return { ...pair, fgValue: fgRaw, bgValue: bgRaw, ratio, pass: ratio >= pair.min };
  });
}

/**
 * The navbar/hero text sits on a PHOTO, so its contrast cannot be known from tokens alone.
 * We compute how bright the photo (under the scrim) may be before white text drops below 4.5:1,
 * assuming a neutral grey photo. The real hero photo must still be checked (PART 2.5).
 */
export function heroTextHeadroom(tokens, minimum = 4.5) {
  const text = parseColor(resolveToken('--color-nav-fg-over-hero', tokens));
  const scrim = parseColor(resolveToken('--color-hero-scrim', tokens));
  const contrastOverGrey = (grey) => {
    const mix = (s) => s * scrim.a + grey * (1 - scrim.a);
    return contrastRatio(text, { r: mix(scrim.r), g: mix(scrim.g), b: mix(scrim.b), a: 1 });
  };
  const worst = contrastOverGrey(255); // a pure white photo
  let low = 0;
  let high = 255;
  for (let i = 0; i < 30; i += 1) {
    const mid = (low + high) / 2;
    if (contrastOverGrey(mid) >= minimum) low = mid;
    else high = mid;
  }
  return { scrimAlpha: scrim.a, ratioOverWhitePhoto: worst, maxGreyLevel: Math.floor(low) };
}

function row(result) {
  const status = result.pass ? 'PASS' : 'FAIL';
  const ratio = `${result.ratio.toFixed(2)}:1`.padEnd(9);
  const need = `>= ${result.min}`.padEnd(7);
  const brief = result.brief ? `brief ~${result.brief.replace('~', '').padEnd(7)}` : ''.padEnd(13);
  return `  ${status}  ${ratio} ${need} ${brief}  ${result.fg} on ${result.bg}  (${result.note})`;
}

export function run(tokensPath) {
  const tokens = loadTokens(tokensPath);
  const required = evaluatePairs(REQUIRED_PAIRS, tokens);
  const advisory = evaluatePairs(ADVISORY_PAIRS, tokens);
  const hero = heroTextHeadroom(tokens);

  console.log('Contrast check (WCAG 2.x) - source: src/styles/tokens.css\n');
  console.log('Required pairs (PART 2.5):');
  required.forEach((r) => console.log(row(r)));
  console.log(
    '\nAdvisory pairs (combinations the components use; reported, do not fail the check):'
  );
  advisory.forEach((r) => console.log(row(r).replace('FAIL', 'WARN')));
  console.log('\nManual check needed (cannot be computed from tokens):');
  console.log('  --color-nav-fg-over-hero / --color-hero-text on the REAL hero photo + scrim');
  console.log(
    `    Scrim is ${Math.round(hero.scrimAlpha * 100)}% dark. White text over a pure-white photo would only reach ` +
      `${hero.ratioOverWhitePhoto.toFixed(2)}:1.`
  );
  console.log(
    `    It stays >= 4.5:1 only where the photo is no brighter than about ${hero.maxGreyLevel}/255 grey.`
  );
  console.log(
    '    Test with the real photograph (sampled-pixel check + visual check) when you have it.\n'
  );

  const failed = required.filter((r) => !r.pass);
  if (failed.length > 0) {
    console.error(`RESULT: FAIL - ${failed.length} required pair(s) below the minimum.`);
    return 1;
  }
  console.log(`RESULT: PASS - all ${required.length} required pairs meet their minimum.`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const here = dirname(fileURLToPath(import.meta.url));
  process.exit(run(resolve(here, '../src/styles/tokens.css')));
}
