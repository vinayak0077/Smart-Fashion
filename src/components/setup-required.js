/**
 * "Setup required" screen (PART 3.1). Shown instead of a raw error when configuration is
 * missing. It lists variable NAMES and reasons only. It never prints a value.
 */
import { h, replaceContent } from '../core/dom.js';
import { announce } from '../core/a11y.js';

export const REASON_TEXT = Object.freeze({
  missing: 'is missing',
  placeholder: 'still has the placeholder value from .env.example',
  'invalid-url': 'is not a valid web address (it should start with https://)',
  'unsupported-value': 'has a value this site does not support',
  'secret-exposed-to-browser':
    'is a SECRET and must NOT be in browser settings. Remove it and keep it only as a server-side secret',
});

/**
 * @param {Array<{ name: string, reason: string }>} problems  from assertConfig()
 * @param {{ mount?: HTMLElement|null }} [options]  where to draw it (default: <main id="main">)
 * @returns {HTMLElement}
 */
export function renderSetupRequired(problems, { mount = document.getElementById('main') } = {}) {
  const titleId = 'setup-required-title';
  const panel = h(
    'section',
    { class: 'c-setup', 'aria-labelledby': titleId, 'data-testid': 'setup-required' },
    [
      h('h2', { class: 'c-setup__title', id: titleId }, 'Setup required'),
      h('p', {}, [
        'Some settings this page needs are not filled in yet. Copy ',
        h('strong', {}, '.env.example'),
        ' to ',
        h('strong', {}, '.env.local'),
        ', fill in the values, then restart the dev server.',
      ]),
      h(
        'ul',
        { class: 'c-setup__list' },
        problems.map((problem) =>
          h('li', {}, [
            h('span', { class: 'c-setup__name' }, problem.name),
            ' ',
            h(
              'span',
              { class: 'c-setup__reason' },
              REASON_TEXT[problem.reason] ?? 'needs attention'
            ),
          ])
        )
      ),
    ]
  );

  if (mount) replaceContent(mount, panel);
  else document.body.appendChild(panel);
  announce('Setup required. Some configuration values are missing.');
  return panel;
}
