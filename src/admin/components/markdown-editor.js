// @path: src/admin/components/markdown-editor.js
/**
 * markdown-editor.js (PLAN_P8_content 013): a Markdown text box with a safe preview, for article and page bodies (D14).
 * Two tabs: "Write" (the text box, built with createFormField so labels, hints and errors work like every other field) and
 * "Preview". The preview is drawn by renderMarkdown() from product-service.js, the SAME parser and sanitiser the shop uses
 * (contentService.getArticleBySlug / getPage), so what staff see is what customers get and no typed HTML ever reaches the page.
 * The text is only ever stored as Markdown; the database repeats the length rules.
 * Styles: src/styles/admin/content.css (.a-md ...).
 *
 * createMarkdownEditor({ label?, name?, value?, hint?, required?, onInput? }) returns the createFormField() handle plus:
 *   el          the whole editor (label, tabs, box or preview, counter, error)
 *   getValue()  the text as typed
 *   setValue(v) replace the text (and refresh the counter and preview)
 *   setError(m) show or clear a message (the field-level message shown under the box)
 *   validate()  true when the text passes the rules of article-model.js (length, no HTML tags / scripts / unsafe links)
 *   showTab('write'|'preview')
 */
import { h, setSafeHTML } from '../../core/dom.js';
import { createFormField } from '../../components/form-field.js';
import { renderMarkdown } from '../../services/product-service.js';
import { BODY_MIN, readingMinutes, unsafeMarkdownReason } from '../lib/article-model.js';
import { BODY_MAX } from '../lib/content-model.js';
import '../../styles/admin/content.css';

const PREVIEW_DELAY_MS = 250;

function countWords(text, minutes) {
  const chars = text.trim().length;
  if (chars === 0) return 'No text yet.';
  return `${chars} characters, about ${minutes} min read.`;
}

/** @param {{ label?: string, name?: string, value?: string, hint?: string, required?: boolean, onInput?: (value: string) => void }} options */
export function createMarkdownEditor({
  label = 'Text',
  name = 'body_md',
  value = '',
  hint = 'Write in Markdown: # Heading, **bold**, *italic*, - list items, [link text](/shop). No HTML.',
  required = true,
  onInput,
} = {}) {
  let timer = null;
  let tab = 'write';

  const field = createFormField({
    label,
    name,
    as: 'textarea',
    value,
    required,
    hint,
    rows: 16,
    validate: (text) => {
      const body = String(text ?? '').replace(/\r\n/g, '\n').trim();
      if (body.length < BODY_MIN) return `Write at least ${BODY_MIN} characters of text.`;
      if (body.length > BODY_MAX) return `Keep the text under ${BODY_MAX} characters.`;
      return unsafeMarkdownReason(body);
    },
    onInput: (text) => {
      updateCount();
      schedulePreview();
      onInput?.(text);
    },
  });

  const writeTab = h('button', { type: 'button', class: 'a-md__tab', id: `${name}-tab-write`, 'aria-pressed': 'true' }, 'Write');
  const previewTab = h('button', { type: 'button', class: 'a-md__tab', id: `${name}-tab-preview`, 'aria-pressed': 'false' }, 'Preview');
  const tabs = h('div', { class: 'a-md__tabs', role: 'group', 'aria-label': `${label}: write or preview` }, [writeTab, previewTab]);
  const count = h('p', { class: 'a-md__count' }, '');
  const preview = h('div', { class: 'a-md__preview' }, []);
  preview.hidden = true;
  const note = h('p', { class: 'a-md__note' }, 'The preview uses the same safe renderer as the shop.');
  note.hidden = true;

  function updateCount() {
    const text = field.getValue();
    count.textContent = countWords(text, readingMinutes(text));
  }

  function drawPreview() {
    const text = field.getValue();
    if (text.trim() === '') {
      preview.textContent = 'Nothing to preview yet.';
      return;
    }
    try {
      // renderMarkdown() parses and SANITISES (same as contentService.withHtml); typed text never becomes markup any other way.
      setSafeHTML(preview, renderMarkdown(text));
    } catch {
      preview.textContent = 'The preview could not be drawn. Your text is still saved in the box.';
    }
  }

  function schedulePreview() {
    if (tab !== 'preview') return;
    clearTimeout(timer);
    timer = setTimeout(drawPreview, PREVIEW_DELAY_MS);
  }

  function showTab(next) {
    tab = next === 'preview' ? 'preview' : 'write';
    const isPreview = tab === 'preview';
    writeTab.setAttribute('aria-pressed', String(!isPreview));
    previewTab.setAttribute('aria-pressed', String(isPreview));
    field.control.closest('.c-field').classList.toggle('a-md--previewing', isPreview);
    preview.hidden = !isPreview;
    note.hidden = !isPreview;
    if (isPreview) drawPreview();
  }

  writeTab.addEventListener('click', () => showTab('write'));
  previewTab.addEventListener('click', () => showTab('preview'));

  // The tabs, preview and counter sit inside the field wrapper, right after the label, so one error message serves both tabs.
  const wrapper = field.el;
  const labelEl = wrapper.querySelector('.c-field__label');
  labelEl.after(tabs);
  field.control.after(preview, note, count);
  wrapper.classList.add('a-md');
  updateCount();

  return {
    ...field,
    el: wrapper,
    setValue(next) {
      field.setValue(next);
      updateCount();
      if (tab === 'preview') drawPreview();
    },
    showTab,
  };
}

// END OF FILE
