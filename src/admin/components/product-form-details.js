// @path: src/admin/components/product-form-details.js
/**
 * product-form-details.js (PLAN_P8-B 028): fit, fabric, care, size guide, questions and answers (FAQs), search (SEO) text, related products.
 * createDetailsSection({ ref, form, faqs, related, selfId }) -> { el, getValue() -> { form, faqs }, setErrors(productErrors, faqErrors) }
 * related = [{ id, name }] for the ids already chosen. Search uses adminProductService.searchProducts.
 */
import { createFormField } from '../../components/form-field.js';
import { h } from '../../core/dom.js';
import { userMessage } from '../../core/errors.js';
import { adminProductService } from '../../services/admin-product-service.js';
import { MAX_RELATED } from '../lib/product-model.js';
import '../../styles/components/basics.css';
import '../../styles/admin/product-form.css';

const MAX_FAQS = 20;

/** @param {{ ref: { sizeGuides: Array<{ id: string, name: string }> }, form?: object, faqs?: object[], related?: Array<{ id: string, name?: string }>, selfId?: string }} options */
export function createDetailsSection({ ref, form = {}, faqs = [], related = [], selfId }) {
  const fields = {
    fit: createFormField({ label: 'Fit', name: 'fit', maxlength: 60, value: form.fit || '', hint: 'For example Regular, Slim or Relaxed.' }),
    fabric: createFormField({ label: 'Fabric', name: 'fabric', as: 'textarea', rows: 2, maxlength: 1000, value: form.fabric || '' }),
    care: createFormField({ label: 'Care instructions', name: 'care', as: 'textarea', rows: 2, maxlength: 1000, value: form.care || '' }),
    size_guide_id: createFormField({
      label: 'Size guide',
      name: 'size_guide_id',
      as: 'select',
      options: [{ value: '', label: 'No size guide' }, ...ref.sizeGuides.map((g) => ({ value: g.id, label: g.name }))],
      value: form.size_guide_id || '',
    }),
    meta_title: createFormField({ label: 'Search title (SEO)', name: 'meta_title', maxlength: 160, value: form.meta_title || '', hint: 'Leave empty to use the product name.' }),
    meta_description: createFormField({ label: 'Search description (SEO)', name: 'meta_description', as: 'textarea', rows: 3, maxlength: 320, value: form.meta_description || '' }),
  };

  // ---- questions and answers ----
  const faqList = faqs.map((f) => ({ ...f }));
  let faqErrors = [];
  const faqBox = h('div', { class: 'a-pform__block' });
  function drawFaqs() {
    const rows = faqList.map((f, i) => {
      const err = faqErrors[i] || {};
      const q = h('input', { type: 'text', class: 'c-field__control', maxlength: 300, 'aria-label': `Question ${i + 1}` });
      q.value = f.question || '';
      q.addEventListener('input', () => { f.question = q.value; });
      const a = h('textarea', { class: 'c-field__control', rows: 3, maxlength: 3000, 'aria-label': `Answer ${i + 1}` });
      a.value = f.answer_md || '';
      a.addEventListener('input', () => { f.answer_md = a.value; });
      const shown = h('input', { type: 'checkbox', 'aria-label': `Show question ${i + 1} in the shop` });
      shown.checked = f.is_published !== false;
      shown.addEventListener('change', () => { f.is_published = shown.checked; });
      return h('div', { class: 'a-pform__faq' }, [
        q, err.question ? h('p', { class: 'c-field__error', role: 'alert' }, err.question) : null,
        a, err.answer_md ? h('p', { class: 'c-field__error', role: 'alert' }, err.answer_md) : null,
        h('label', { class: 'a-pform__check' }, [shown, ' Show in the shop']),
        h('button', { type: 'button', class: 'c-button c-button--secondary', onClick: () => { faqList.splice(i, 1); faqErrors = []; drawFaqs(); } }, 'Remove question'),
      ]);
    });
    const add = h('button', { type: 'button', class: 'c-button c-button--secondary', disabled: faqList.length >= MAX_FAQS, onClick: () => { faqList.push({ question: '', answer_md: '', is_published: true }); faqErrors = []; drawFaqs(); } }, 'Add a question');
    faqBox.replaceChildren(h('h3', { class: 'a-pform__subhead' }, 'Questions and answers'), ...rows, add);
  }
  drawFaqs();

  // ---- related products ----
  let chosen = related.map((r) => ({ id: r.id, name: r.name || r.id }));
  let relatedError = '';
  const chosenList = h('ul', { class: 'a-pform__related' });
  const results = h('ul', { class: 'a-pform__related' });
  const relStatus = h('p', { class: 'c-field__hint', role: 'status' });
  const search = createFormField({ label: 'Find a product to relate', name: 'related-search', type: 'search', autocomplete: 'off', hint: `Up to ${MAX_RELATED} related products.` });
  function drawChosen() {
    chosenList.replaceChildren(
      ...chosen.map((p) => h('li', {}, [h('span', {}, p.name), ' ', h('button', { type: 'button', class: 'c-button c-button--secondary', 'aria-label': `Remove ${p.name}`, onClick: () => { chosen = chosen.filter((c) => c.id !== p.id); drawChosen(); } }, 'Remove')])),
    );
    if (relatedError) chosenList.append(h('li', { class: 'c-field__error', role: 'alert' }, relatedError));
  }
  drawChosen();
  let timer = null;
  async function runSearch() {
    const text = search.getValue().trim();
    results.replaceChildren();
    if (text.length < 2) {
      relStatus.textContent = '';
      return;
    }
    relStatus.textContent = 'Searching...';
    try {
      const found = (await adminProductService.searchProducts(text)) || [];
      const usable = found.filter((p) => p.id !== selfId && !chosen.some((c) => c.id === p.id));
      relStatus.textContent = usable.length ? '' : 'No products found.';
      results.replaceChildren(
        ...usable.map((p) =>
          h('li', {}, [h('span', {}, p.name || p.slug || p.id), ' ', h('button', {
            type: 'button',
            class: 'c-button c-button--secondary',
            disabled: chosen.length >= MAX_RELATED,
            onClick: () => { chosen.push({ id: p.id, name: p.name || p.slug || p.id }); relatedError = ''; drawChosen(); runSearch(); },
          }, 'Add')]),
        ),
      );
    } catch (error) {
      relStatus.textContent = userMessage(error);
    }
  }
  search.control.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(runSearch, 350);
  });

  const el = h('div', { class: 'a-pform__fields' }, [
    fields.fit.el, fields.fabric.el, fields.care.el, fields.size_guide_id.el,
    faqBox,
    h('div', { class: 'a-pform__block' }, [h('h3', { class: 'a-pform__subhead' }, 'Related products'), chosenList, search.el, relStatus, results]),
    fields.meta_title.el, fields.meta_description.el,
  ]);

  return {
    el,
    getValue: () => ({
      form: { ...Object.fromEntries(Object.entries(fields).map(([key, f]) => [key, f.getValue()])), related_ids: chosen.map((c) => c.id) },
      faqs: faqList.map((f) => ({ question: f.question || '', answer_md: f.answer_md || '', is_published: f.is_published !== false })),
    }),
    setErrors(productErrors = {}, faqsErr = []) {
      Object.entries(fields).forEach(([key, f]) => f.setError(productErrors[key] || ''));
      relatedError = productErrors.related_ids || '';
      drawChosen();
      faqErrors = Array.isArray(faqsErr) ? faqsErr : [];
      drawFaqs();
    },
  };
}

// END OF FILE
