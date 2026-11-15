// @path: scripts/audit-headers.mjs
// Security header audit (Phase 9). Reads the generated dist/_headers and checks it.
//   node scripts/audit-headers.mjs            (reads dist/_headers)
//   node scripts/audit-headers.mjs path/to/_headers
// Exit code 1 when any ERROR is found. This checks the TEXT only: it does not prove what
// a live server sends. After deploying, run:  curl -I https://YOUR-SITE/admin/index.html
import { readFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Parse Netlify _headers text into [{ path, headers: { lowercaseName: value } }]. */
export function parseHeadersFile(text) {
  const blocks = [];
  let current = null;
  for (const raw of String(text || '').split(/\r?\n/)) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    if (!/^\s/.test(raw)) {
      current = { path: raw.trim(), headers: {} };
      blocks.push(current);
    } else if (current) {
      const i = raw.indexOf(':');
      if (i > 0) current.headers[raw.slice(0, i).trim().toLowerCase()] = raw.slice(i + 1).trim();
    }
  }
  return blocks;
}

/** Parse a CSP string into { directiveName: [sources] }. */
export function parseCsp(value) {
  const out = {};
  for (const part of String(value || '').split(';')) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    if (tokens.length) out[tokens[0].toLowerCase()] = tokens.slice(1);
  }
  return out;
}

const THIRD_PARTY = /razorpay|cloudflare/i;

function auditBlock(block, label, { admin }, errors, warnings) {
  const h = block.headers;
  const say = (list, msg) => list.push(`${label}: ${msg}`);

  if ((h['x-content-type-options'] || '').toLowerCase() !== 'nosniff')
    say(errors, 'X-Content-Type-Options must be "nosniff".');
  if (!h['referrer-policy']) say(errors, 'Referrer-Policy is missing.');
  else if (!/^(no-referrer|same-origin|strict-origin|strict-origin-when-cross-origin)$/i.test(h['referrer-policy']))
    say(errors, `Referrer-Policy "${h['referrer-policy']}" is too loose.`);
  if (!h['permissions-policy']) say(errors, 'Permissions-Policy is missing.');
  else {
    for (const api of ['camera', 'microphone', 'geolocation']) {
      if (!new RegExp(`${api}=\\(\\)`).test(h['permissions-policy']))
        say(errors, `Permissions-Policy should switch off "${api}".`);
    }
  }

  if (!h['content-security-policy']) {
    say(errors, 'Content-Security-Policy is missing.');
    return;
  }
  const csp = parseCsp(h['content-security-policy']);
  const need = (name, wanted) => {
    const got = csp[name];
    if (!got) return say(errors, `CSP has no "${name}".`);
    if (wanted && !(got.length === 1 && got[0] === wanted))
      say(errors, `CSP "${name}" should be exactly ${wanted} (found: ${got.join(' ')}).`);
  };
  need('default-src', "'self'");
  need('frame-ancestors', "'none'");
  need('object-src', "'none'");
  need('base-uri', "'self'");
  need('form-action', "'self'");
  if (!csp['script-src']) say(errors, 'CSP has no "script-src".');

  for (const [name, sources] of Object.entries(csp)) {
    for (const s of sources) {
      if (s === "'unsafe-eval'") say(errors, `CSP "${name}" allows 'unsafe-eval'.`);
      if (s === "'unsafe-inline'")
        say(name === 'script-src' ? errors : warnings, `CSP "${name}" allows 'unsafe-inline'.`);
      if (s === '*' || /^https?:$/i.test(s) || s === 'http:' || s === 'https:')
        say(errors, `CSP "${name}" allows a whole scheme or "*" (${s}).`);
      if (/^http:\/\//i.test(s) && !/^http:\/\/localhost/i.test(s))
        say(errors, `CSP "${name}" allows a non-secure address (${s}).`);
      if (/YOUR_/i.test(s)) say(errors, `CSP "${name}" still holds a placeholder (${s}). Set VITE_SUPABASE_URL and rebuild.`);
    }
  }

  if (admin) {
    const script = csp['script-src'] || [];
    if (!(script.length === 1 && script[0] === "'self'"))
      say(errors, `admin script-src should be only 'self' (found: ${script.join(' ')}).`);
    if (!((csp['frame-src'] || []).join(' ') === "'none'"))
      say(errors, "admin frame-src should be 'none'.");
    for (const [name, sources] of Object.entries(csp)) {
      if (sources.some((s) => THIRD_PARTY.test(s)))
        say(errors, `admin CSP "${name}" lists a payment or CAPTCHA address.`);
    }
  }
}

/** @returns {{ errors: string[], warnings: string[] }} */
export function auditHeaders(text) {
  const errors = [];
  const warnings = [];
  const blocks = parseHeadersFile(text);
  if (!blocks.length) return { errors: ['No header rules found in the file.'], warnings };
  const all = blocks.find((b) => b.path === '/*');
  const admin = blocks.find((b) => b.path === '/admin/*');
  if (!all) errors.push('There is no "/*" rule.');
  else auditBlock(all, '/*', { admin: false }, errors, warnings);
  if (!admin) errors.push('There is no "/admin/*" rule (admin needs its own strict policy, D31).');
  else auditBlock(admin, '/admin/*', { admin: true }, errors, warnings);
  return { errors, warnings };
}

function main() {
  const file = process.argv[2] || 'dist/_headers';
  if (!existsSync(file)) {
    console.error(`FAILED: ${file} does not exist. Run "npm run build" first.`);
    process.exit(1);
  }
  const { errors, warnings } = auditHeaders(readFileSync(file, 'utf8'));
  warnings.forEach((w) => console.warn('WARNING:', w));
  if (errors.length) {
    errors.forEach((e) => console.error('ERROR:', e));
    console.error(`FAILED: ${errors.length} problem(s) in ${file}.`);
    process.exit(1);
  }
  console.log(`OK: ${file} passed the header audit (text only; check a live site with curl -I).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
// END OF FILE
