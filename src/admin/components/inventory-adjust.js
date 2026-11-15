// @path: src/admin/components/inventory-adjust.js
/**
 * Change-stock drawer (PLAN_P8-C 012): add, remove or set a counted number, always with a reason (and a note for "other"),
 * plus the low-stock level of the size. Checks with inventory-model.js first; the database repeats every rule, never lets stock
 * go below the units held for open orders, and writes the history row in the same step. Only shown to people with inventory.manage.
 * createInventoryAdjust({ onDone }) -> { open(row), close() }   row = a row of the inventory list; onDone() reloads the list.
 */
import { createFormField } from '../../components/form-field.js';
import { toast } from '../../components/toast.js';
import { h } from '../../core/dom.js';
import { userMessage } from '../../core/errors.js';
import { adminInventoryService } from '../../services/admin-inventory-service.js';
import { MODES, NOTE_MAX, REASONS, REASONS_FOR, availableOf, validateAdjustment, validateThreshold } from '../lib/inventory-model.js';
import { createAdminDrawer } from './drawer.js';
import '../../styles/components/basics.css';
import '../../styles/admin/inventory.css';

const QUANTITY_HINTS = {
  add: 'How many units to add.',
  remove: 'How many units to take out.',
  set: 'The number you counted on the shelf. It replaces the current stock.',
};

/** @param {{ onDone?: () => void }} [options] */
export function createInventoryAdjust({ onDone } = {}) {
  const drawer = createAdminDrawer({ title: 'Change stock', id: 'inventory-adjust' });
  let row = null;
  let busy = false;

  function facts(r) {
    const item = (label, value) => [h('dt', {}, label), h('dd', {}, value)];
    return h('dl', { class: 'a-inv__facts' }, [
      ...item('Product', r.product_name),
      ...item('Colour and size', [r.color, r.size].filter(Boolean).join(' / ')),
      ...item('SKU', r.sku),
      ...item('On hand', String(r.on_hand)),
      ...item('Held for open orders', String(r.reserved)),
      ...item('Available', String(availableOf(r))),
    ]);
  }

  function render() {
    const modeField = createFormField({
      label: 'What do you want to do?',
      name: 'stock-mode',
      as: 'select',
      value: 'add',
      required: true,
      options: Object.entries(MODES).map(([value, label]) => ({ value, label })),
    });
    const quantityField = createFormField({
      label: 'Quantity',
      name: 'stock-quantity',
      inputmode: 'numeric',
      required: true,
      hint: QUANTITY_HINTS.add,
      autocomplete: 'off',
    });
    const reasonField = createFormField({
      label: 'Reason',
      name: 'stock-reason',
      as: 'select',
      required: true,
      options: [{ value: '', label: 'Choose a reason' }],
    });
    const noteField = createFormField({
      label: 'Note (needed for "Other")',
      name: 'stock-note',
      as: 'textarea',
      rows: 3,
      maxlength: NOTE_MAX,
      hint: `At most ${NOTE_MAX} characters. It is kept in the history.`,
    });
    const preview = h('p', { class: 'a-inv__preview', role: 'status' });
    const message = h('p', { class: 'a-inv__message', role: 'alert' });
    message.hidden = true;

    function fillReasons() {
      const keys = REASONS_FOR[modeField.getValue()] || [];
      reasonField.control.replaceChildren(
        h('option', { value: '' }, 'Choose a reason'),
        ...keys.map((key) => h('option', { value: key }, REASONS[key])),
      );
      reasonField.control.value = '';
      const hint = quantityField.el.querySelector('.c-field__hint');
      if (hint) hint.textContent = QUANTITY_HINTS[modeField.getValue()] || '';
    }

    function current() {
      return { mode: modeField.getValue(), quantity: quantityField.getValue(), reason: reasonField.getValue(), note: noteField.getValue() };
    }

    function updatePreview() {
      const input = current();
      if (input.quantity.trim() === '') {
        preview.textContent = '';
        return;
      }
      const result = validateAdjustment({ ...input, reason: input.reason || 'correction' }, row);
      if (result.ok) {
        const { delta, new_on_hand: next } = result.value;
        const sign = delta > 0 ? '+' : '';
        preview.textContent = `New stock: ${next} (${sign}${delta}). Available after: ${Math.max(0, next - (Number(row.reserved) || 0))}.`;
      } else {
        preview.textContent = result.errors.quantity || '';
      }
    }

    function showFieldErrors(errors = {}) {
      modeField.setError(errors.mode || null);
      quantityField.setError(errors.quantity || null);
      reasonField.setError(errors.reason || null);
      noteField.setError(errors.note || null);
    }

    modeField.control.addEventListener('input', () => {
      fillReasons();
      updatePreview();
    });
    quantityField.control.addEventListener('input', updatePreview);
    fillReasons();

    // ----- low-stock level -----
    const thresholdField = createFormField({
      label: 'Low-stock level',
      name: 'stock-threshold',
      inputmode: 'numeric',
      value: String(row.low_stock_threshold ?? 0),
      hint: 'You are warned when the available stock is at or below this number. 0 turns the warning off.',
      autocomplete: 'off',
    });
    const thresholdBtn = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Save level');
    thresholdBtn.addEventListener('click', async () => {
      if (busy) return;
      const checked = validateThreshold(thresholdField.getValue());
      if (!checked.ok) {
        thresholdField.setError(checked.error);
        return;
      }
      thresholdField.setError(null);
      busy = true;
      thresholdBtn.disabled = true;
      try {
        await adminInventoryService.setThreshold(row.variant_id, checked.value);
        row.low_stock_threshold = checked.value;
        toast.success('Low-stock level saved.');
        onDone?.();
      } catch (error) {
        thresholdField.setError(userMessage(error));
      }
      busy = false;
      thresholdBtn.disabled = false;
    });

    // ----- buttons -----
    const cancel = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Close');
    const save = h('button', { type: 'button', class: 'c-button c-button--primary' }, 'Save stock change');
    cancel.addEventListener('click', () => drawer.close());
    save.addEventListener('click', async () => {
      if (busy) return;
      message.hidden = true;
      const input = current();
      const checked = validateAdjustment(input, row);
      showFieldErrors(checked.errors);
      if (!checked.ok) {
        const first = ['mode', 'quantity', 'reason', 'note'].find((k) => checked.errors[k]);
        ({ mode: modeField, quantity: quantityField, reason: reasonField, note: noteField })[first]?.control.focus();
        return;
      }
      busy = true;
      save.disabled = true;
      try {
        const result = await adminInventoryService.adjust({
          variantId: row.variant_id,
          mode: input.mode,
          quantity: input.quantity,
          reason: input.reason,
          note: input.note,
          expectedOnHand: row.on_hand,
        });
        toast.success(`Stock changed. On hand is now ${result.on_hand}.`);
        drawer.close();
        onDone?.();
      } catch (error) {
        if (error?.code === 'CONFLICT_VERSION') {
          toast.fromError(error);
          message.textContent = 'The stock changed while this was open. The list was reloaded: open this size again.';
          message.hidden = false;
          onDone?.();
        } else if (error?.details?.errors && typeof error.details.errors === 'object') {
          showFieldErrors(error.details.errors);
          message.textContent = userMessage(error);
          message.hidden = false;
        } else {
          message.textContent = userMessage(error);
          message.hidden = false;
        }
      }
      busy = false;
      save.disabled = false;
    });

    drawer.setTitle('Change stock');
    drawer.setBody(
      h('div', { class: 'a-inv__form' }, [
        facts(row),
        modeField.el,
        quantityField.el,
        reasonField.el,
        noteField.el,
        preview,
        message,
        h('div', { class: 'a-inv__section' }, [h('h3', { class: 'a-inv__heading' }, 'Low-stock warning'), thresholdField.el, thresholdBtn]),
      ]),
    );
    drawer.setActions([cancel, save]);
  }

  return {
    open(next) {
      row = { ...next };
      busy = false;
      render();
      drawer.open();
    },
    close() {
      drawer.close();
    },
  };
}

// END OF FILE
