import { describe, it, expect } from 'vitest';
import { ESLint } from 'eslint';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const eslint = new ESLint({ cwd: root });

async function lint(code, filePath) {
  const [result] = await eslint.lintText(code, { filePath: `${root}${filePath}` });
  return result.messages.filter((m) => m.severity === 2).map((m) => m.ruleId);
}

describe('ESLint rule: Supabase SDK only inside src/adapters/backend and src/adapters/storage', () => {
  const importLine =
    "import { createClient } from '@supabase/supabase-js';\nexport const c = createClient;\n";

  it('FAILS in a page', async () => {
    expect(await lint(importLine, 'src/pages/shop.js')).toContain('no-restricted-imports');
  });
  it('FAILS in a service, a component, core and config', async () => {
    for (const path of [
      'src/services/cartService.js',
      'src/components/navbar.js',
      'src/core/x.js',
      'src/config/x.js',
      'src/adapters/payments/x.js',
      'src/adapters/email/x.js',
    ]) {
      expect(await lint(importLine, path), path).toContain('no-restricted-imports');
    }
  });
  it('FAILS for other @supabase packages and for a CDN import', async () => {
    expect(
      await lint("import x from '@supabase/auth-js';\nexport default x;\n", 'src/pages/a.js')
    ).toContain('no-restricted-imports');
    expect(
      await lint(
        "import x from 'https://esm.sh/@supabase/supabase-js@2';\nexport default x;\n",
        'src/pages/a.js'
      )
    ).toContain('no-restricted-imports');
  });
  it('FAILS for a dynamic import()', async () => {
    expect(
      await lint("export const load = () => import('@supabase/supabase-js');\n", 'src/pages/a.js')
    ).toContain('no-restricted-syntax');
  });
  it('is ALLOWED in the two adapter folders', async () => {
    expect(await lint(importLine, 'src/adapters/backend/supabase/client.js')).toEqual([]);
    expect(await lint(importLine, 'src/adapters/storage/supabase.js')).toEqual([]);
  });
});

describe('ESLint rule: no raw HTML injection', () => {
  it('FAILS on innerHTML / outerHTML / insertAdjacentHTML / document.write', async () => {
    for (const code of [
      'el.innerHTML = x;',
      'el.outerHTML = x;',
      "el.insertAdjacentHTML('beforeend', x);",
      'document.write(x);',
    ]) {
      expect(
        await lint(`export const f = (el, x) => { ${code} };\n`, 'src/pages/a.js'),
        code
      ).toContain('no-restricted-syntax');
    }
  });
  it('allows reading innerHTML-free code', async () => {
    expect(
      await lint('export const f = (el, x) => { el.textContent = x; };\n', 'src/pages/a.js')
    ).toEqual([]);
  });
});
