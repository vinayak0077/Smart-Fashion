// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { renderPlaceholder } from '../../src/pages/placeholder.js';
import { renderSetupRequired } from '../../src/components/setup-required.js';

const good = {
  VITE_BACKEND: 'supabase',
  VITE_SUPABASE_URL: 'https://abcdefgh.supabase.co',
  VITE_SUPABASE_ANON_KEY: 'sb_publishable_abc',
  VITE_SITE_URL: 'https://shop.example.com',
  VITE_STORAGE_PUBLIC_BUCKET: 'product-images',
};

function setupPage(label = 'Product', phase = '3') {
  document.body.replaceChildren();
  document.body.dataset.label = label;
  document.body.dataset.phase = phase;
  const main = document.createElement('main');
  main.id = 'main';
  document.body.append(main);
  return main;
}
const q = (id) => document.querySelector(`[data-testid="${id}"]`);

describe('placeholder page (shared shell)', () => {
  let main;
  beforeEach(() => {
    main = setupPage();
  });
  it('renders the shell status and the matched clean-URL route', () => {
    renderPlaceholder({ location: { pathname: '/products/blue-jeans' }, env: good });
    expect(main.querySelector('h1').textContent).toBe('Product');
    expect(q('shell-status').textContent).toMatch(/Shared shell loaded/);
    expect(q('route-status').textContent).toContain('route "product"');
    expect(q('route-status').textContent).toContain('slug = blue-jeans');
  });
  it('shows "Setup required" with NAMES only when configuration is missing', () => {
    renderPlaceholder({
      location: { pathname: '/shop' },
      env: { VITE_SUPABASE_ANON_KEY: 'sb_publishable_SHOULD_NOT_APPEAR' },
    });
    const panel = q('setup-required');
    expect(panel).not.toBeNull();
    expect(panel.textContent).toContain('VITE_SUPABASE_URL');
    expect(panel.textContent).toContain('is missing');
    expect(main.textContent).not.toContain('SHOULD_NOT_APPEAR');
    expect(q('config-status')).toBeNull();
  });
  it('does not claim success it cannot prove when configuration is complete', () => {
    renderPlaceholder({ location: { pathname: '/shop' }, env: good });
    expect(q('setup-required')).toBeNull();
    expect(q('config-status').textContent).toMatch(/not verified against the real services/);
  });
  it('handles a file opened directly (no route)', () => {
    renderPlaceholder({ location: { pathname: '/admin/index.html' }, env: good });
    expect(q('route-status').textContent).toMatch(/opened directly/);
  });
  it('returns null when the page has no <main id="main">', () => {
    document.body.replaceChildren();
    expect(renderPlaceholder({ env: good })).toBeNull();
  });
});

describe('Setup required component', () => {
  it('explains each problem reason in plain English and is labelled for screen readers', () => {
    const main = setupPage();
    const panel = renderSetupRequired(
      [
        { name: 'A_VAR', reason: 'placeholder' },
        { name: 'B_VAR', reason: 'invalid-url' },
        { name: 'VITE_X_SECRET', reason: 'secret-exposed-to-browser' },
      ],
      { mount: main }
    );
    expect(panel.getAttribute('aria-labelledby')).toBe('setup-required-title');
    expect(document.getElementById('setup-required-title').textContent).toBe('Setup required');
    expect(panel.querySelectorAll('li')).toHaveLength(3);
    expect(panel.textContent).toMatch(/placeholder value/);
    expect(panel.textContent).toMatch(/SECRET and must NOT be in browser settings/);
  });
});
