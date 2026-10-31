// Reads src/styles/tokens.css so other tools (contrast check, theme-color) use the SAME
// values the browser uses. Nothing is duplicated.
import { readFileSync } from 'node:fs';

/** @returns {Record<string,string>} map of "--name" -> raw value text */
export function parseTokens(css) {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const tokens = {};
  const declaration = /(--[\w-]+)\s*:\s*([^;]+);/g;
  let match;
  while ((match = declaration.exec(withoutComments)) !== null) {
    if (!(match[1] in tokens)) tokens[match[1]] = match[2].trim();
  }
  return tokens;
}

/** Follow var(--x) chains until a real value is reached. */
export function resolveToken(name, tokens, depth = 0) {
  if (depth > 20) throw new Error(`Token reference loop at ${name}`);
  const raw = tokens[name];
  if (raw === undefined) throw new Error(`Token ${name} is not defined in tokens.css`);
  const ref = raw.match(/^var\(\s*(--[\w-]+)\s*\)$/);
  return ref ? resolveToken(ref[1], tokens, depth + 1) : raw;
}

export function loadTokens(path) {
  return parseTokens(readFileSync(path, 'utf8'));
}
