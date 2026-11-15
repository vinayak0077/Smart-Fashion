// @path: src/admin/components/product-form-images.js
/**
 * product-form-images.js (PLAN_P8-B 027): upload, preview, reorder, alt text, colour and remove for product pictures.
 * Each picture is resized in the browser to three WebP widths (480, 960, 1600) and uploaded at once through
 * adminProductService.uploadImage. Pictures only belong to the product when the form is saved. A new picture that is removed
 * before saving is deleted from storage straight away. Rules (types, sizes, limit of 12) come from product-images-model.js.
 * createImagesSection({ productKey, images, colors }) -> { el, getValue(), setErrors(list), setColors(colors) }
 */
import { toast } from '../../components/toast.js';
import { h } from '../../core/dom.js';
import { userMessage } from '../../core/errors.js';
import { adminProductService } from '../../services/admin-product-service.js';
import { ALT_MAX, MAX_IMAGES, WIDTHS, checkSourceFile, checkSourceSize, moveImage, targetSizes } from '../lib/product-images-model.js';
import '../../styles/components/basics.css';
import '../../styles/admin/product-form.css';

function toBlob(bitmap, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d').drawImage(bitmap, 0, 0, width, height);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob && blob.type === 'image/webp' ? resolve(blob) : reject(new Error('This browser cannot make WebP pictures.'))), 'image/webp', 0.85);
  });
}

/** @param {{ productKey: string, images?: object[], colors?: Array<{ slug: string, name: string }> }} options */
export function createImagesSection({ productKey, images = [], colors = [] }) {
  let items = images.map((i) => ({ ...i, isNew: false }));
  let colorList = colors;
  let errors = [];
  let busy = false;

  const status = h('p', { class: 'c-field__hint', role: 'status' });
  const picker = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', multiple: true, id: 'a-pform-files', class: 'a-pform__file' });
  const list = h('ul', { class: 'a-pform__images' });
  const el = h('div', { class: 'a-pform__fields' }, [
    h('p', { class: 'c-field__hint' }, `Up to ${MAX_IMAGES} pictures (JPG, PNG or WebP, at least 480 pixels wide). The first picture is the main one. Describe every picture for people who cannot see it.`),
    h('div', { class: 'c-field' }, [h('label', { class: 'c-field__label', for: 'a-pform-files' }, 'Add pictures'), picker]),
    status,
    list,
  ]);

  function draw() {
    list.replaceChildren(
      ...items.map((item, i) => {
        const err = errors[i] || {};
        const alt = h('input', { type: 'text', class: 'c-field__control', maxlength: ALT_MAX, 'aria-label': `Description of picture ${i + 1}` });
        alt.value = item.alt_text || '';
        if (err.alt_text) alt.setAttribute('aria-invalid', 'true');
        alt.addEventListener('input', () => { item.alt_text = alt.value; });
        const color = h('select', { class: 'c-field__control', 'aria-label': `Colour of picture ${i + 1}` }, [
          h('option', { value: '' }, 'All colours'),
          ...colorList.map((c) => h('option', { value: c.slug }, c.name || c.slug)),
        ]);
        color.value = item.color || '';
        color.addEventListener('change', () => { item.color = color.value || null; });
        const move = (to) => { items = moveImage(items, i, to); draw(); };
        return h('li', { class: 'a-pform__image' }, [
          h('img', { src: adminProductService.imageUrl(item.path_480), alt: item.alt_text || '', width: 96, height: 96, class: 'a-pform__thumb' }),
          h('div', { class: 'a-pform__image-fields' }, [
            alt,
            err.alt_text ? h('p', { class: 'c-field__error', role: 'alert' }, err.alt_text) : null,
            color,
            err.color ? h('p', { class: 'c-field__error', role: 'alert' }, err.color) : null,
          ]),
          h('div', { class: 'a-pform__image-buttons' }, [
            h('button', { type: 'button', class: 'c-button c-button--secondary', disabled: i === 0, 'aria-label': `Move picture ${i + 1} earlier`, onClick: () => move(i - 1) }, 'Earlier'),
            h('button', { type: 'button', class: 'c-button c-button--secondary', disabled: i === items.length - 1, 'aria-label': `Move picture ${i + 1} later`, onClick: () => move(i + 1) }, 'Later'),
            h('button', { type: 'button', class: 'c-button c-button--danger', 'aria-label': `Remove picture ${i + 1}`, onClick: () => remove(i) }, 'Remove'),
          ]),
        ]);
      }),
    );
  }

  async function remove(index) {
    const [gone] = items.splice(index, 1);
    errors = [];
    draw();
    if (gone?.isNew) await adminProductService.discardUploads([gone.path_480, gone.path_960, gone.path_1600]);
  }

  async function addFiles(files) {
    for (const file of files) {
      if (items.length >= MAX_IMAGES) {
        status.textContent = `At most ${MAX_IMAGES} pictures per product.`;
        break;
      }
      const problem = checkSourceFile(file);
      if (problem) {
        status.textContent = `${file.name}: ${problem}`;
        continue;
      }
      status.textContent = `Preparing ${file.name}...`;
      try {
        const bitmap = await createImageBitmap(file);
        const sizeProblem = checkSourceSize(bitmap.width, bitmap.height);
        if (sizeProblem) {
          status.textContent = `${file.name}: ${sizeProblem}`;
          continue;
        }
        const sizes = targetSizes(bitmap.width, bitmap.height);
        const blobs = {};
        for (let n = 0; n < WIDTHS.length; n += 1) blobs[WIDTHS[n]] = await toBlob(bitmap, sizes[n].width, sizes[n].height);
        bitmap.close?.();
        status.textContent = `Uploading ${file.name}...`;
        const saved = await adminProductService.uploadImage(productKey, blobs);
        const biggest = sizes[sizes.length - 1];
        items.push({ id: undefined, color: null, path_480: saved.path_480, path_960: saved.path_960, path_1600: saved.path_1600, width: biggest.width, height: biggest.height, alt_text: '', isNew: true });
        status.textContent = '';
        errors = [];
        draw();
      } catch (error) {
        status.textContent = `${file.name}: ${userMessage(error)}`;
      }
    }
  }

  picker.addEventListener('change', async () => {
    if (busy) return;
    busy = true;
    picker.disabled = true;
    const files = [...(picker.files || [])];
    try {
      await addFiles(files);
    } catch (error) {
      toast.fromError(error);
    }
    picker.value = '';
    picker.disabled = false;
    busy = false;
  });
  draw();

  return {
    el,
    getValue: () => items.map((i) => ({ id: i.id, color: i.color || null, path_480: i.path_480, path_960: i.path_960, path_1600: i.path_1600, width: i.width, height: i.height, alt_text: i.alt_text || '' })),
    setErrors(list2 = []) {
      errors = Array.isArray(list2) ? list2 : [];
      draw();
    },
    setColors(next) {
      colorList = next;
      items.forEach((i) => { if (i.color && !next.some((c) => c.slug === i.color)) i.color = null; });
      draw();
    },
  };
}

// END OF FILE
