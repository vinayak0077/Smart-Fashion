// npm run lint:tokens
// PART 2.1 rule: ALL colours and sizes live in src/styles/tokens.css. This check FAILS (exit 1)
// when any other file under src/ (or any page .html) contains:
//   - a hex colour (#fff, #FAF8F5 ...)
//   - a colour function (rgb(), rgba(), hsl(), hsla(), hwb(), lab(), lch(), oklab(), oklch())
//   - a plain colour name used as a CSS colour (white, black, red ...)
//   - a "magic" pixel size in CSS (anything except 0, 1px, 2px; media-query widths are allowed)
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const TOKENS_FILE = 'src/styles/tokens.css';
const COLOR_NAMES =
  'black|white|red|green|blue|yellow|orange|purple|pink|gray|grey|silver|navy|teal|maroon|brown|gold';
const HEX = '#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![0-9a-zA-Z_-])';

/** Replace comments with spaces so line numbers stay correct and comment text is ignored. */
function blankBlockComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
}
function blankHtmlComments(text) {
  return text.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
}

/**
 * @param {string} file  project-relative path with forward slashes
 * @param {string} content
 * @returns {Array<{ file: string, line: number, rule: string, text: string }>}
 */
export function findViolations(file, content) {
  if (file === TOKENS_FILE) return [];
  const isCss = file.endsWith('.css');
  const isHtml = file.endsWith('.html');
  const found = [];
  const clean = isHtml
    ? blankHtmlComments(blankBlockComments(content))
    : blankBlockComments(content);
  const lines = clean.split('\n');
  const original = content.split('\n');

  lines.forEach((line, index) => {
    const add = (rule) => found.push({ file, line: index + 1, rule, text: original[index].trim() });

    if (isCss) {
      // Only look at declarations, not selectors such as "#abc:hover".
      const body = line.includes('{') ? line.slice(line.indexOf('{') + 1) : line;
      const isDeclaration = line.includes('{') || /^\s*[a-zA-Z-]+\s*:/.test(line);
      if (!isDeclaration) return;
      if (new RegExp(HEX).test(body)) add('hex-color');
      if (/\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i.test(body)) add('color-function');
      const decl = body.match(/^\s*([a-zA-Z-]+)\s*:\s*(.*)$/);
      if (
        decl &&
        /(color|background|border|outline|fill|stroke|shadow)/i.test(decl[1]) &&
        !decl[1].startsWith('--')
      ) {
        if (new RegExp(`(?:^|[\\s,(])(?:${COLOR_NAMES})(?=[\\s,;)]|$)`, 'i').test(decl[2]))
          add('color-name');
      }
      // Skip at-rules (media query widths are the one allowed use of raw pixels).
      if (!/^\s*@(media|container|supports|import)\b/.test(line)) {
        for (const m of body.matchAll(/(?<![\w.-])(\d*\.?\d+)px\b/g)) {
          if (!['0', '1', '2'].includes(String(Number(m[1])))) {
            add('magic-pixel-size');
            break;
          }
        }
      }
    } else {
      // JS and HTML: flag hex colours only where they are clearly used as colours.
      const asWholeString = new RegExp(`['"\`]#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6})['"\`]`);
      const afterColon = new RegExp(`:\\s*['"\`]?${HEX}`);
      if (asWholeString.test(line) || afterColon.test(line)) add('hex-color');
      if (/\b(?:rgba?|hsla?|hwb|oklch|oklab)\(/i.test(line)) add('color-function');
    }
  });
  return found;
}

function walk(dir, root, out) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, root, out);
    else out.push(relative(root, full).split(sep).join('/'));
  }
}

/** Files that must obey the rule: everything under src/ plus the page .html files. */
export function listScannedFiles(root) {
  const all = [];
  walk(join(root, 'src'), root, all);
  for (const entry of readdirSync(root)) {
    if (entry.endsWith('.html')) all.push(entry);
  }
  try {
    walk(join(root, 'admin'), root, all);
  } catch {
    /* no admin folder */
  }
  return all.filter((f) => /\.(css|js|html)$/.test(f));
}

export function scanProject(root) {
  const files = listScannedFiles(root);
  const violations = files.flatMap((file) =>
    findViolations(file, readFileSync(join(root, file), 'utf8'))
  );
  return { files, violations };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const { files, violations } = scanProject(root);
  if (violations.length > 0) {
    console.error(
      'Token check FAILED. Raw colours/sizes are only allowed in src/styles/tokens.css:\n'
    );
    violations.forEach((v) => console.error(`  ${v.file}:${v.line}  [${v.rule}]  ${v.text}`));
    console.error(
      '\nFix: use a variable such as var(--color-text) or var(--space-4) from tokens.css.'
    );
    process.exit(1);
  }
  console.log(
    `Token check passed: ${files.length} files scanned, no raw colours or magic pixel sizes found.`
  );
}
