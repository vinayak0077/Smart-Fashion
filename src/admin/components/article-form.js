// @path: src/admin/components/article-form.js
/**
 * article-form.js (PLAN_P8_content 016): the form shared by articles and content pages.
 * createArticleForm({ kind: 'article' | 'page', initial? }) -> { el, getForm(), setErrors(errors), focusFirst() }
 * getForm() returns the text values that article-model.js validateArticleForm() expects (the service checks them again,
 * and the database checks them a third time). The body is Markdown only, with a safe preview (markdown-editor.js).
 * The cover picture is a stored path typed as text: no upload service exists yet (see DECISIONS_LOG P8J-6).
 */
import { h } from '../../core/dom.js';
import { createFormField } from '../../components/form-field.js';
import { ARTICLE_LABELS, ARTICLE_LABEL_TEXT, emptyForm, PAGE_KINDS, PAGE_KIND_LABELS } from '../lib/article-model.js';
import { slugFromTitle } from '../lib/content-model.js';
import { createMarkdownEditor } from './markdown-editor.js';

/** @param {{ kind?: 'article'|'page', initial?: object }} options */
export function createArticleForm({ kind = 'article', initial } = {}) {
  const start = { ...emptyForm(kind), ...(initial || {}) };
  const isArticle = kind === 'article';
  const fields = {};
  let slugTouched = start.slug !== '';

  fields.title = createFormField({ label: 'Title', name: 'title', value: start.title, required: true, maxlength: 200, onInput: (v) => {
    if (!slugTouched && fields.slug) fields.slug.setValue(slugFromTitle(v));
  } });
  fields.slug = createFormField({ label: 'Address (slug)', name: 'slug', value: start.slug, required: true, maxlength: 100, hint: 'Small letters, numbers and hyphens, for example "spring-style-guide". Changing it changes the web address.', onInput: () => { slugTouched = true; } });

  if (isArticle) {
    fields.excerpt = createFormField({ label: 'Summary', name: 'excerpt', as: 'textarea', rows: 3, value: start.excerpt, required: true, maxlength: 400, hint: 'One or two sentences shown on cards.' });
  } else {
    fields.page_kind = createFormField({ label: 'Page type', name: 'page_kind', as: 'select', value: start.page_kind, options: PAGE_KINDS.map((value) => ({ value, label: PAGE_KIND_LABELS[value] })) });
  }

  const body = createMarkdownEditor({ label: 'Text', name: 'body_md', value: start.body_md });

  if (isArticle) {
    fields.cover_image_path = createFormField({ label: 'Cover picture (stored path)', name: 'cover_image_path', value: start.cover_image_path, maxlength: 500, hint: 'A picture already in the content-images storage, for example articles/spring/cover-960.webp. Leave empty for none.' });
    fields.cover_alt = createFormField({ label: 'Picture description', name: 'cover_alt', value: start.cover_alt, maxlength: 160, hint: 'Required when there is a picture (for screen readers).' });
    fields.label = createFormField({ label: 'Label', name: 'label', as: 'select', value: start.label, options: ARTICLE_LABELS.map((value) => ({ value, label: ARTICLE_LABEL_TEXT[value] })) });
    fields.featured_rank = createFormField({ label: 'Featured order', name: 'featured_rank', value: start.featured_rank, inputmode: 'numeric', maxlength: 3, hint: 'Lower numbers come first on the home page. Leave empty to follow the newest-first order.' });
  }

  fields.publish_at = createFormField({ label: 'Publish time (India time)', name: 'publish_at', type: 'datetime-local', value: start.publish_at, hint: 'Optional. Used when you press Publish. Empty means now. Only articles can be scheduled.' });
  if (!isArticle) fields.publish_at.setDisabled?.(true);
  fields.seo_title = createFormField({ label: 'Search title', name: 'seo_title', value: start.seo_title, maxlength: 160, hint: 'Optional.' });
  fields.seo_description = createFormField({ label: 'Search description', name: 'seo_description', as: 'textarea', rows: 2, value: start.seo_description, maxlength: 320, hint: 'Optional.' });

  const order = isArticle
    ? ['title', 'slug', 'excerpt', 'cover_image_path', 'cover_alt', 'label', 'featured_rank', 'publish_at', 'seo_title', 'seo_description']
    : ['title', 'slug', 'page_kind', 'seo_title', 'seo_description'];
  const parts = [];
  for (const key of order) {
    parts.push(fields[key].el);
    if (key === (isArticle ? 'excerpt' : 'page_kind')) parts.push(body.el);
  }
  const el = h('form', { class: 'a-content-form' }, parts);
  el.setAttribute('novalidate', '');
  el.addEventListener('submit', (e) => e.preventDefault());

  function getForm() {
    const form = { kind, body_md: body.getValue() };
    for (const key of order) form[key] = fields[key].getValue();
    return form;
  }

  function setErrors(errors = {}) {
    for (const key of order) fields[key].setError(errors[key] || '');
    body.setError(errors.body_md || '');
  }

  function focusFirst() {
    fields.title.control.focus();
  }

  return { el, getForm, setErrors, focusFirst };
}

// END OF FILE
