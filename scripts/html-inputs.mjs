// Finds every *.html file that Vite must build (D01: "globbing every *.html").
// Written with plain fs (not fs.globSync) so it works on every supported Node version.
import { readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const SKIP_DIRS = new Set([
  'node_modules',
  'dist',
  'public',
  'supabase',
  'tests',
  'scripts',
  'src',
  '.git',
]);

/**
 * @param {string} root  absolute path of the project root
 * @returns {Record<string,string>}  { "index": "/abs/index.html", "admin/login": "/abs/admin/login.html" }
 */
export function findHtmlInputs(root) {
  const inputs = {};
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      if (entry.startsWith('.')) continue;
      const full = join(dir, entry);
      const info = statSync(full);
      if (info.isDirectory()) {
        if (!SKIP_DIRS.has(entry)) walk(full);
      } else if (entry.endsWith('.html')) {
        const key = relative(root, full)
          .split(sep)
          .join('/')
          .replace(/\.html$/, '');
        inputs[key] = full;
      }
    }
  };
  walk(root);
  return inputs;
}
