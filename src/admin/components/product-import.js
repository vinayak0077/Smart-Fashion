// @path: src/admin/components/product-import.js
/**
 * product-import.js (PLAN_P8-B 019): CSV import drawer for products.
 * Steps: choose a .csv file -> the file is checked (adminProductService.previewImport, nothing is saved) -> the person sees
 * a summary, the problems or a preview -> only when the file is fine and the person confirms, importProducts() saves
 * ALL rows or none. Import creates NEW products only. The template can be downloaded here.
 *   const imp = createProductImport({ onDone: () => table.reload() });  imp.open();
 */
import { toast } from '../../components/toast.js';
import { h } from '../../core/dom.js';
import { userMessage } from '../../core/errors.js';
import { adminProductService } from '../../services/admin-product-service.js';
import { checkCsvFile, groupByProduct, issueText, summaryText } from '../lib/product-csv.js';
import { createAdminDrawer } from './drawer.js';
import { downloadTextFile } from '../lib/download-text.js';
import '../../styles/components/basics.css';
import '../../styles/admin/products.css';

function rupees(minor) {
  return Number.isInteger(minor) ? `\u20B9${Math.floor(minor / 100)}.${String(minor % 100).padStart(2, '0')}` : '';
}

/** @param {{ onDone?: () => void }} [options] */
export function createProductImport({ onDone } = {}) {
  const drawer = createAdminDrawer({ title: 'Import products' });
  let text = '';
  let check = null;
  let busy = false;

  const input = h('input', { type: 'file', accept: '.csv,text/csv', class: 'a-products__file', id: 'a-products-file' });
  const fileLabel = h('label', { class: 'c-field__label', for: 'a-products-file' }, 'CSV file');
  const status = h('p', { class: 'a-products__import-status', role: 'status' });
  const result = h('div', { class: 'a-products__import-result' });
  const templateBtn = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Download template');
  const importBtn = h('button', { type: 'button', class: 'c-button c-button--primary' }, 'Import products');
  const closeBtn = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Close');
  importBtn.hidden = true;

  const intro = h('p', { class: 'a-products__lead' }, [
    'One row per colour and size. Rows with the same product_slug are one product. Prices are in rupees. ',
    'Import creates new products only: a slug or SKU that already exists is refused. Nothing is saved until you confirm, and if any row is wrong nothing is imported.',
  ]);
  const body = h('div', { class: 'a-products__import' }, [intro, h('div', { class: 'c-field' }, [fileLabel, input]), status, result]);

  function reset() {
    text = '';
    check = null;
    busy = false;
    input.value = '';
    status.textContent = '';
    result.replaceChildren();
    importBtn.hidden = true;
    importBtn.disabled = false;
  }

  function showProblems(errors, warnings = []) {
    const list = h('ul', { class: 'a-products__issues' }, errors.map((e) => h('li', {}, issueText(e))));
    const parts = [h('h3', { class: 'a-products__subhead' }, 'Problems to fix'), list];
    if (warnings.length) {
      parts.push(h('h3', { class: 'a-products__subhead' }, 'Notes'), h('ul', { class: 'a-products__issues' }, warnings.map((w) => h('li', {}, issueText(w)))));
    }
    result.replaceChildren(...parts);
  }

  function showPreview(preview, shown, total) {
    const products = groupByProduct(preview);
    const rows = products.map((p) =>
      h('tr', {}, [
        h('td', {}, p.name || ''),
        h('td', {}, p.slug || ''),
        h('td', {}, p.category_slug || ''),
        h('td', { class: 'a-products__num' }, rupees(p.base_price_minor)),
        h('td', { class: 'a-products__num' }, rupees(p.sale_price_minor)),
        h('td', { class: 'a-products__num' }, String(p.variants.length)),
        h('td', {}, p.status || 'draft'),
      ]),
    );
    const table = h('table', { class: 'a-products__preview' }, [
      h('caption', { class: 'c-sr-only' }, 'Products found in the file'),
      h('thead', {}, [
        h('tr', {}, ['Name', 'Slug', 'Category', 'Price', 'Sale price', 'Sizes', 'Status'].map((t) => h('th', { scope: 'col' }, t))),
      ]),
      h('tbody', {}, rows),
    ]);
    const note = shown < total ? h('p', { class: 'a-products__hint' }, `The preview shows the first ${shown} rows. All ${total} rows will be imported.`) : null;
    result.replaceChildren(h('h3', { class: 'a-products__subhead' }, 'Preview'), h('div', { class: 'a-products__scroll' }, [table]), note);
  }

  async function chooseFile() {
    const file = input.files?.[0];
    result.replaceChildren();
    importBtn.hidden = true;
    check = null;
    if (!file) {
      status.textContent = '';
      return;
    }
    const problem = checkCsvFile(file);
    if (problem) {
      status.textContent = problem;
      return;
    }
    busy = true;
    status.textContent = 'Checking the file...';
    try {
      text = await file.text();
      check = await adminProductService.previewImport(text);
      status.textContent = summaryText(check);
      if (check.ok) {
        const preview = Array.isArray(check.preview) ? check.preview : [];
        showPreview(preview, preview.length, check.variants ?? preview.length);
        if ((check.warnings || []).length) {
          result.append(h('h3', { class: 'a-products__subhead' }, 'Notes'), h('ul', { class: 'a-products__issues' }, check.warnings.map((w) => h('li', {}, issueText(w)))));
        }
        importBtn.hidden = false;
      } else {
        showProblems(check.errors || [], check.warnings || []);
      }
    } catch (error) {
      status.textContent = userMessage(error);
    }
    busy = false;
  }

  async function commit() {
    if (busy || !check?.ok) return;
    busy = true;
    importBtn.disabled = true;
    status.textContent = 'Importing...';
    try {
      const done = await adminProductService.importProducts(text);
      if (done && done.ok === false) {
        status.textContent = 'Nothing was imported. Fix the problems below and choose the file again.';
        showProblems(done.errors || []);
        importBtn.hidden = true;
      } else {
        toast.success(`Imported ${done.products} product${done.products === 1 ? '' : 's'} (${done.variants} sizes).`);
        drawer.close();
        onDone?.();
      }
    } catch (error) {
      status.textContent = userMessage(error);
    }
    busy = false;
    importBtn.disabled = false;
  }

  input.addEventListener('change', chooseFile);
  importBtn.addEventListener('click', commit);
  closeBtn.addEventListener('click', () => drawer.close());
  templateBtn.addEventListener('click', () => downloadTextFile('products-template.csv', adminProductService.templateCsv(), 'text/csv'));

  drawer.setBody(body);
  drawer.setActions([importBtn, templateBtn, closeBtn]);

  return {
    open() {
      reset();
      if (!drawer.el.isConnected) document.body.append(drawer.el);
      drawer.open();
    },
    close: () => drawer.close(),
  };
}

// END OF FILE
