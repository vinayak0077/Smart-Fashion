// npm run check:assets
// Fails (exit code 1) when brand images that production needs are missing.
// Brief 5.1 additions: "the production build must fail a check if the hero images are missing".
// Only file names are checked here, not the quality of the photographs.

import { existsSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';

const root = resolve(process.cwd(), 'public', 'brand');

// Each group needs at least one of its file names to exist (webp or jpg both fine).
const REQUIRED = [
  { label: 'Hero image, desktop', files: ['hero-desktop.webp', 'hero-desktop.jpg'] },
  { label: 'Hero image, tablet', files: ['hero-tablet.webp', 'hero-tablet.jpg'] },
  { label: 'Hero image, mobile', files: ['hero-mobile.webp', 'hero-mobile.jpg'] },
  { label: 'Social share image (1200x630)', files: ['og-default.jpg'] },
];

function found(names) {
  return names.find((name) => {
    const path = join(root, name);
    return existsSync(path) && statSync(path).size > 0;
  });
}

const missing = [];
for (const item of REQUIRED) {
  const hit = found(item.files);
  if (hit) {
    console.log(`ok       ${item.label}: public/brand/${hit}`);
  } else {
    console.log(`MISSING  ${item.label}: put one of ${item.files.join(' or ')} in public/brand/`);
    missing.push(item.label);
  }
}

if (missing.length > 0) {
  console.error(`\nFAILED: ${missing.length} brand image(s) missing. Do not launch without them.`);
  process.exit(1);
}
console.log('\nOK: all required brand images exist.');

// END OF FILE
