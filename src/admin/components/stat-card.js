// @path: src/admin/components/stat-card.js
/**
 * Stat card (PLAN_P7 024): one number on the dashboard. Pass href to make the whole card a link to the filtered list.
 * The caller formats value and change (money, counts): this component only shows text. Change is never colour-only:
 * it has an arrow and hidden words for screen readers.
 */
import { h } from '../../core/dom.js';
import '../../styles/components/basics.css';
import '../../styles/admin/cards.css';

const ARROWS = Object.freeze({ up: '\u25B2', down: '\u25BC', flat: '\u25CF' });
const WORDS = Object.freeze({ up: 'Up', down: 'Down', flat: 'No change' });

/**
 * @param {{ label: string, value?: string, hint?: string, href?: string,
 *           change?: { text: string, direction?: 'up'|'down'|'flat', tone?: 'good'|'bad'|'neutral' } }} options
 * @returns {{ el: HTMLElement, setValue: (value: string) => void, setLoading: (loading: boolean) => void,
 *             setChange: (change: object|null) => void }}
 */
export function createStatCard({ label, value = '', hint, href, change } = {}) {
  if (!label) throw new Error('createStatCard(): a label is required');

  const valueEl = h('p', { class: 'a-stat__value' }, value);
  const changeEl = h('p', { class: 'a-stat__change' });
  changeEl.hidden = true;
  const parts = [h('p', { class: 'a-stat__label' }, label), valueEl, changeEl, hint ? h('p', { class: 'a-stat__hint' }, hint) : null];
  const el = href ? h('a', { class: 'a-stat a-stat--link', href }, parts) : h('div', { class: 'a-stat' }, parts);

  function setChange(next) {
    if (!next || !next.text) {
      changeEl.hidden = true;
      changeEl.replaceChildren();
      changeEl.className = 'a-stat__change';
      return;
    }
    const direction = ARROWS[next.direction] ? next.direction : 'flat';
    const tone = ['good', 'bad'].includes(next.tone) ? next.tone : 'neutral';
    changeEl.className = `a-stat__change a-stat__change--${tone}`;
    changeEl.replaceChildren(
      h('span', { 'aria-hidden': 'true' }, `${ARROWS[direction]} `),
      h('span', { class: 'c-sr-only' }, `${WORDS[direction]}: `),
      String(next.text),
    );
    changeEl.hidden = false;
  }
  setChange(change);

  return {
    el,
    setValue(next) {
      valueEl.textContent = String(next ?? '');
      el.classList.remove('is-loading');
      el.removeAttribute('aria-busy');
    },
    setLoading(loading) {
      el.classList.toggle('is-loading', Boolean(loading));
      if (loading) el.setAttribute('aria-busy', 'true');
      else el.removeAttribute('aria-busy');
    },
    setChange,
  };
}

// END OF FILE
