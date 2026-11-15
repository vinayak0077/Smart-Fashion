// Accessible FAQ accordion (Phase 3, plan item 025).
// Each question is a <button aria-expanded aria-controls>; each answer is a region.
// Keyboard: Enter/Space toggles (native button), ArrowUp/ArrowDown/Home/End move between questions.
//
// ASSUMED faq shape (I have not seen the faqs columns): { id?, question, answer_md? | answer_html? | answer? }.
// answer_html is shown with setSafeHTML (sanitised); anything else is shown as text paragraphs.

import { h, setSafeHTML } from '../core/dom.js';

let uid = 0;

function buildAnswer(faq) {
  const body = h('div', { class: 'faq__answer-body' });
  if (typeof faq.answer_html === 'string' && faq.answer_html.trim()) {
    setSafeHTML(body, faq.answer_html);
    return body;
  }
  const text = faq.answer ?? faq.answer_md ?? '';
  for (const para of String(text).split(/\n{2,}/)) {
    if (para.trim()) body.append(h('p', {}, para.trim()));
  }
  return body;
}

/**
 * @param {Array} faqs
 * @param {{ heading?: string, allowMultiple?: boolean }} [options]
 * @returns {{ el: HTMLElement, openAll, closeAll }} el is null-safe: empty list gives an empty section element
 */
export function createFaqAccordion(faqs, options = {}) {
  const { heading = 'Frequently asked questions', allowMultiple = false } = options;
  const items = (Array.isArray(faqs) ? faqs : []).filter((f) => f && String(f.question || '').trim());
  const root = h('section', { class: 'faq', 'aria-label': heading });
  if (items.length === 0) {
    root.hidden = true;
    return { el: root, openAll() {}, closeAll() {} };
  }

  const groupId = `faq-${++uid}`;
  const entries = items.map((faq, i) => {
    const buttonId = `${groupId}-q${i}`;
    const panelId = `${groupId}-a${i}`;
    const button = h(
      'button',
      { class: 'faq__question', type: 'button', id: buttonId, 'aria-expanded': 'false', 'aria-controls': panelId },
      [h('span', { class: 'faq__question-text' }, String(faq.question)), h('span', { class: 'faq__icon', 'aria-hidden': 'true' })],
    );
    const panel = h('div', { class: 'faq__answer', id: panelId, role: 'region', 'aria-labelledby': buttonId, hidden: true }, [
      buildAnswer(faq),
    ]);
    const item = h('div', { class: 'faq__item' }, [h('h3', { class: 'faq__heading' }, button), panel]);
    return { button, panel, item };
  });

  function setOpen(entry, open) {
    entry.button.setAttribute('aria-expanded', open ? 'true' : 'false');
    entry.panel.hidden = !open;
    entry.item.classList.toggle('is-open', open);
  }

  entries.forEach((entry, i) => {
    entry.button.addEventListener('click', () => {
      const willOpen = entry.button.getAttribute('aria-expanded') !== 'true';
      if (willOpen && !allowMultiple) entries.forEach((other) => other !== entry && setOpen(other, false));
      setOpen(entry, willOpen);
    });
    entry.button.addEventListener('keydown', (event) => {
      let target = null;
      if (event.key === 'ArrowDown') target = entries[(i + 1) % entries.length];
      else if (event.key === 'ArrowUp') target = entries[(i - 1 + entries.length) % entries.length];
      else if (event.key === 'Home') target = entries[0];
      else if (event.key === 'End') target = entries[entries.length - 1];
      if (target) {
        event.preventDefault();
        target.button.focus();
      }
    });
  });

  root.append(h('h2', { class: 'faq__title' }, heading), h('div', { class: 'faq__list' }, entries.map((e) => e.item)));

  return {
    el: root,
    openAll() {
      if (allowMultiple) entries.forEach((e) => setOpen(e, true));
    },
    closeAll() {
      entries.forEach((e) => setOpen(e, false));
    },
  };
}

// END OF FILE
