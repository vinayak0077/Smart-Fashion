// @path: src/admin/pages/product-form.js
/**
 * Product create and edit (PLAN_P8-B 023): one script for admin/product-create.html and admin/product-edit.html.
 * Sections: basics, pricing, sizes (colours and variants), pictures, details. One Save button sends everything through
 * adminProductService.save, which checks it and the database repeats the checks. The edit page sends the version it loaded; if
 * someone saved first the person is told and can reload (no silent overwrite, D35). Edit also has Duplicate, Archive / Restore, Delete.
 * Saving a new product goes to its edit page. Saving an edit reloads the product so new sizes get their ids.
 */
import { toast } from '../../components/toast.js';
import { h } from '../../core/dom.js';
import { userMessage } from '../../core/errors.js';
import { adminProductService } from '../../services/admin-product-service.js';
import { createBasicsSection } from '../components/product-form-basics.js';
import { createDetailsSection } from '../components/product-form-details.js';
import { createImagesSection } from '../components/product-form-images.js';
import { createPricingSection } from '../components/product-form-pricing.js';
import { createVariantsSection } from '../components/product-form-variants.js';
import { confirmAction } from '../components/confirm-dialog.js';
import { isVersionConflict } from '../lib/edit-conflict.js';
import { initAdminPage } from '../guard.js';
import { mountAdminLayout } from '../layout.js';
import '../../styles/components/basics.css';
import '../../styles/admin/product-form.css';

const LIST_URL = '/admin/products.html';
const EDIT_URL = '/admin/product-edit.html?id=';

function card(title, content, hint) {
  return h('section', { class: 'a-pform__card' }, [h('h2', { class: 'a-pform__title' }, title), hint ? h('p', { class: 'c-field__hint' }, hint) : null, content]);
}

function newKey() {
  return globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

async function main() {
  const ctx = await initAdminPage();
  if (!ctx) return;
  const isEdit = document.body.dataset.page === 'admin-product-edit';
  const layout = mountAdminLayout({ ctx, title: isEdit ? 'Edit product' : 'Add a product' });
  const productId = new URLSearchParams(location.search).get('id');
  const holder = h('div', { class: 'a-pform' });
  layout.content.append(holder);

  function problem(text) {
    holder.replaceChildren(
      h('p', { class: 'a-pform__message', role: 'alert' }, text),
      h('a', { class: 'c-button c-button--secondary', href: LIST_URL }, 'Back to products'),
    );
  }

  async function load() {
    holder.replaceChildren(h('p', { role: 'status' }, 'Loading...'));
    if (isEdit && !productId) return problem('Choose a product from the list first.');
    try {
      const ref = await adminProductService.getReference();
      const data = isEdit ? await adminProductService.getForEdit(productId) : null;
      const related = data && data.form.related_ids.length ? await adminProductService.getProductsByIds(data.form.related_ids) : [];
      return build(ref, data, related);
    } catch (error) {
      return problem(`${userMessage(error)} Reload the page to try again.`);
    }
  }

  function build(ref, data, related) {
    const version = data?.version;
    const currentId = data?.id;
    const form = data?.form || {};
    const imageKey = currentId || newKey();
    let saving = false;

    const basics = createBasicsSection({ ref, form, isNew: !isEdit });
    const pricing = createPricingSection({ ref, form });
    const images = createImagesSection({ productKey: imageKey, images: data?.images || [], colors: (data?.colors || []).map((c) => ({ slug: c.slug, name: c.name })) });
    const variants = createVariantsSection({ colors: data?.colors || [], variants: data?.variants || [], onColorsChange: (colors) => images.setColors(colors) });
    const details = createDetailsSection({ ref, form, faqs: data?.faqs || [], related, selfId: currentId });

    const message = h('p', { class: 'a-pform__message', role: 'alert' });
    message.hidden = true;
    const saveBtn = h('button', { type: 'button', class: 'c-button c-button--primary' }, isEdit ? 'Save changes' : 'Add product');
    const reloadBtn = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Reload the latest version');
    reloadBtn.hidden = true;
    const bar = h('div', { class: 'a-pform__bar' }, [saveBtn, h('a', { class: 'c-button c-button--secondary', href: LIST_URL }, 'Back to products'), reloadBtn]);

    function showError(error) {
      const e = error?.details?.errors ?? {};
      basics.setErrors(e.product || {});
      pricing.setErrors(e.product || {});
      details.setErrors(e.product || {}, e.faqs);
      variants.setErrors(e.colors, e.variants);
      images.setErrors(e.images);
      message.textContent = userMessage(error);
      message.hidden = false;
      reloadBtn.hidden = !isVersionConflict(error);
      (holder.querySelector('[aria-invalid="true"]') || message).scrollIntoView?.({ block: 'center' });
      holder.querySelector('[aria-invalid="true"]')?.focus?.();
    }

    async function save() {
      if (saving) return;
      saving = true;
      saveBtn.disabled = true;
      message.hidden = true;
      reloadBtn.hidden = true;
      [basics, pricing].forEach((s) => s.setErrors({}));
      try {
        const b = basics.getValue();
        const d = details.getValue();
        const v = variants.getValue();
        const result = await adminProductService.save({
          id: currentId,
          version,
          form: { ...b, ...pricing.getValue(), ...d.form },
          colors: v.colors,
          variants: v.variants,
          images: images.getValue(),
          faqs: d.faqs,
        });
        toast.success(isEdit ? 'Product saved.' : 'Product added.');
        if (isEdit) await load();
        else location.assign(`${EDIT_URL}${result.id}`);
        return;
      } catch (error) {
        showError(error);
      }
      saving = false;
      saveBtn.disabled = false;
    }

    saveBtn.addEventListener('click', save);
    reloadBtn.addEventListener('click', () => load());

    const parts = [];
    if (isEdit) {
      parts.push(h('p', { class: 'a-pform__meta' }, `Status: ${data.product.status}. Version ${data.version}.`));
      parts.push(extraActions(data));
    }
    parts.push(
      card('Basics', basics.el),
      card('Price and tax', pricing.el),
      card('Colours and sizes', variants.el, 'A product has colours, and each colour has sizes. Each size has its own SKU.'),
      card('Pictures', images.el),
      card('Details and search', details.el),
      message,
      bar,
    );
    holder.replaceChildren(...parts);
    return undefined;
  }

  function extraActions(data) {
    const archived = data.product.status === 'archived';
    const duplicate = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Duplicate');
    duplicate.addEventListener('click', async () => {
      duplicate.disabled = true;
      try {
        const copy = await adminProductService.duplicate(data.id);
        toast.success('A copy was added as a draft.');
        location.assign(`${EDIT_URL}${copy.id}`);
      } catch (error) {
        toast.fromError(error);
        duplicate.disabled = false;
      }
    });
    const toggle = h('button', { type: 'button', class: 'c-button c-button--secondary' }, archived ? 'Restore from archive' : 'Archive');
    toggle.addEventListener('click', async () => {
      const result = await confirmAction({
        title: archived ? 'Restore product' : 'Archive product',
        message: archived ? 'The product comes back as a draft.' : 'The product is hidden from the shop. You can restore it later.',
        confirmLabel: archived ? 'Restore' : 'Archive',
        onConfirm: () => (archived ? adminProductService.restore(data.id, data.version) : adminProductService.archive(data.id, data.version)),
      });
      if (result.confirmed) {
        toast.success(archived ? 'Product restored as a draft.' : 'Product archived.');
        await load();
      }
    });
    const del = h('button', { type: 'button', class: 'c-button c-button--danger' }, 'Delete');
    del.addEventListener('click', async () => {
      const result = await confirmAction({
        title: 'Delete product',
        message: `Delete "${data.product.name}"? This is refused when the product has order history: archive it instead.`,
        confirmLabel: 'Delete',
        danger: true,
        onConfirm: () => adminProductService.remove(data.id, data.version),
      });
      if (result.confirmed) {
        toast.success('Product deleted.');
        location.assign(LIST_URL);
      }
    });
    return h('div', { class: 'a-pform__extra' }, [duplicate, toggle, del]);
  }

  await load();
}

main();

// END OF FILE
