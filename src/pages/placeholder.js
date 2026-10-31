/**
 * PHASE 0 PLACEHOLDER ENTRY - shared by every placeholder page.
 * It proves the shared shell works: CSS layers, fonts, JS modules, clean-URL routing and the
 * configuration check. Each real page (built in Phases 2-8) replaces its own placeholder and
 * gets its own entry module. Delete this file when no placeholder page is left.
 */
import { assertConfig } from '../config/index.js';
import { matchRoute } from '../core/router.js';
import { h, replaceContent } from '../core/dom.js';
import { renderSetupRequired } from '../components/setup-required.js';

/**
 * @param {{ doc?: Document, location?: Location, env?: Record<string, unknown> }} [options]
 */
export function renderPlaceholder({ doc = document, location = window.location, env } = {}) {
  const main = doc.getElementById('main');
  if (!main) return null;

  const label = doc.body.dataset.label || 'This page';
  const phase = doc.body.dataset.phase || '?';
  const hit = matchRoute(location.pathname);

  let routeText;
  if (hit) {
    const params = Object.entries(hit.params);
    routeText = `Clean URL matched route "${hit.route.name}"${
      params.length ? ` with ${params.map(([k, v]) => `${k} = ${v}`).join(', ')}` : ''
    }.`;
  } else {
    routeText = 'This file is opened directly (no clean-URL route is involved).';
  }

  const card = h('section', { class: 'c-placeholder', 'data-testid': 'placeholder' }, [
    h('p', { class: 'u-text-caps u-text-muted' }, 'Smart Fashion - Phase 0 scaffold'),
    h('h1', {}, label),
    h('p', {}, `This is a placeholder. The real page is built in Phase ${phase}.`),
    h(
      'p',
      { class: 'c-placeholder__status', 'data-testid': 'shell-status' },
      'Shared shell loaded: HTML, CSS, fonts and JavaScript modules are working.'
    ),
    h('p', { class: 'c-placeholder__label', 'data-testid': 'route-status' }, routeText),
  ]);
  replaceContent(main, card);

  const problems = env ? assertConfig({ env }) : assertConfig();
  if (problems.length > 0) {
    main.appendChild(
      h('div', { class: 'l-stack' }, [
        h(
          'p',
          { class: 'u-text-muted' },
          'Expected during Phase 0: no Supabase project is connected yet, so the settings below are still missing.'
        ),
      ])
    );
    renderSetupRequiredInto(main, problems);
  } else {
    card.appendChild(
      h(
        'p',
        { class: 'c-placeholder__status', 'data-testid': 'config-status' },
        'Configuration check passed (values were not verified against the real services).'
      )
    );
  }
  return main;
}

function renderSetupRequiredInto(main, problems) {
  const holder = h('div', { 'data-testid': 'setup-holder' });
  main.appendChild(holder);
  renderSetupRequired(problems, { mount: holder });
}

if (typeof document !== 'undefined' && document.body && document.body.dataset.page) {
  renderPlaceholder();
}
