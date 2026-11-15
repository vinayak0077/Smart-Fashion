// @path: src/admin/components/pincode-panel.js
/**
 * PIN code panel (PLAN_P8_shipping 015): paste a list, see a preview, save it; change the pasted PINs in one go; browse the saved ones.
 * Pasted list: one PIN per line, several PINs on a line, or "PIN, city, state, yes/no" (yes/no = Cash on Delivery).
 * The browser only reads and explains (pincode-model.js). The database checks every change again and writes ONE audit row per bulk change.
 * createPincodePanel({ zones, onChanged? }) -> { el, reload(), setZones(zones) }
 */
import { toast } from '../../components/toast.js';
import { createFormField } from '../../components/form-field.js';
import { h } from '../../core/dom.js';
import { userMessage } from '../../core/errors.js';
import { adminShippingService } from '../../services/admin-shipping-service.js';
import { createDataTable } from './data-table.js';
import { confirmAction } from './confirm-dialog.js';
import { INDIAN_STATES, summarisePins } from '../lib/pincode-model.js';
import '../../styles/components/basics.css';
import '../../styles/admin/orders.css';
import '../../styles/admin/shipping.css';

const BULK_ACTIONS = [
  { value: 'cod_on', label: 'Allow Cash on Delivery' },
  { value: 'cod_off', label: 'Stop Cash on Delivery' },
  { value: 'on', label: 'Switch on' },
  { value: 'off', label: 'Switch off' },
  { value: 'remove', label: 'Remove' },
];

const COD_FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'yes', label: 'Cash on Delivery allowed' },
  { value: 'no', label: 'Cash on Delivery not allowed' },
];

function badge(text, tone) {
  return h('span', { class: `a-orders__badge a-orders__badge--${tone}` }, text);
}

/** @param {{ zones?: object[], onChanged?: () => void }} [options] */
export function createPincodePanel({ zones = [], onChanged = () => {} } = {}) {
  let zoneList = zones;
  let table = null;
  let tableHost = null;

  const zoneName = (id) => zoneList.find((z) => z.id === id)?.name || '';
  const zoneOptions = () => zoneList.map((z) => ({ value: z.id, label: z.name }));

  const zoneField = createFormField({ label: 'Zone for these PIN codes', name: 'pin_zone', as: 'select', required: true, value: zoneList[0]?.id || '', options: zoneOptions() });
  const stateField = createFormField({
    label: 'State for PIN codes that have none (optional)',
    name: 'default_state',
    autocomplete: 'off',
    value: '',
    hint: `Full official name, for example Punjab. Needed when your list has only PIN numbers. Known names: ${INDIAN_STATES.length} states and union territories.`,
  });
  const actionField = createFormField({ label: 'Change the PIN codes in the box', name: 'pin_action', as: 'select', value: BULK_ACTIONS[0].value, options: BULK_ACTIONS });

  const listLabel = h('label', { class: 'a-shipping__label', for: 'shipping-pin-list' }, 'PIN codes (paste here)');
  const textarea = h('textarea', { id: 'shipping-pin-list', name: 'pin_list', class: 'a-shipping__textarea', rows: '8', spellcheck: 'false', autocomplete: 'off', placeholder: '141401\n141402, Khanna, Punjab, yes\n110001, New Delhi, Delhi, no' });
  const listHint = h('p', { class: 'a-shipping__check-hint' }, 'One PIN per line, or "PIN, city, state, yes/no" (yes or no = Cash on Delivery allowed). Up to 5000 at a time.');
  const listError = h('p', { class: 'a-orders__message', role: 'alert' });
  listError.hidden = true;
  const preview = h('div', { class: 'a-shipping__preview', 'aria-live': 'polite' });
  const message = h('p', { class: 'a-orders__message', role: 'alert' });
  message.hidden = true;

  function showMessage(text) {
    message.textContent = text || '';
    message.hidden = !text;
  }

  function renderPreview() {
    const parsed = adminShippingService.previewPincodes(textarea.value);
    if (parsed.total === 0 && parsed.errors.length === 0) {
      preview.replaceChildren(h('p', { class: 'a-orders__hint' }, 'Nothing pasted yet.'));
      return parsed;
    }
    const s = summarisePins(parsed.rows);
    const parts = [
      `${s.count} valid PIN ${s.count === 1 ? 'code' : 'codes'}`,
      `${s.cod} with Cash on Delivery, ${s.noCod} without`,
    ];
    if (parsed.duplicates) parts.push(`${parsed.duplicates} repeated (counted once)`);
    if (parsed.errors.length) parts.push(`${parsed.errors.length} lines cannot be used`);
    const nodes = [h('p', {}, `${parts.join('. ')}.`)];
    if (s.states.length) nodes.push(h('p', { class: 'a-orders__hint' }, `States in the list: ${s.states.join(', ')}.`));
    if (parsed.errors.length) {
      nodes.push(
        h(
          'ul',
          { class: 'a-shipping__errors' },
          parsed.errors.slice(0, 5).map((e) => h('li', {}, `Line ${e.line}: ${e.reason}`)),
        ),
      );
      if (parsed.errors.length > 5) nodes.push(h('p', { class: 'a-orders__hint' }, `And ${parsed.errors.length - 5} more.`));
    }
    preview.replaceChildren(...nodes);
    return parsed;
  }

  textarea.addEventListener('input', () => {
    listError.hidden = true;
    renderPreview();
  });

  async function reload() {
    if (table) await table.reload();
  }

  const saveBtn = h('button', { type: 'button', class: 'c-button c-button--primary' }, 'Save PIN codes');
  saveBtn.addEventListener('click', async () => {
    showMessage('');
    listError.hidden = true;
    zoneField.setError(null);
    stateField.setError(null);
    saveBtn.disabled = true;
    try {
      const r = await adminShippingService.savePincodes({ zoneId: zoneField.getValue(), text: textarea.value, defaultState: stateField.getValue() });
      toast.success(`${r?.added ?? 0} added, ${r?.updated ?? 0} updated${r?.skipped ? `, ${r.skipped} lines skipped` : ''}.`);
      textarea.value = '';
      renderPreview();
      await reload();
      onChanged();
    } catch (error) {
      const errs = error?.details?.errors || {};
      if (errs.list) {
        listError.textContent = errs.list;
        listError.hidden = false;
      }
      if (errs.default_state) stateField.setError(errs.default_state);
      if (!errs.list && !errs.default_state) showMessage(userMessage(error));
    }
    saveBtn.disabled = false;
  });

  const applyBtn = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Apply to these PIN codes');
  applyBtn.addEventListener('click', async () => {
    showMessage('');
    const parsed = renderPreview();
    const pins = parsed.rows.map((r) => r.pincode);
    const action = actionField.getValue();
    if (pins.length === 0) {
      showMessage('Paste at least one valid PIN code first.');
      return;
    }
    const run = () => adminShippingService.changePincodes({ pincodes: pins, action });
    try {
      if (action === 'remove') {
        const result = await confirmAction({
          title: 'Remove PIN codes',
          message: `Remove ${pins.length} PIN ${pins.length === 1 ? 'code' : 'codes'}? Customers there can no longer check out. Orders already placed do not change.`,
          confirmLabel: 'Remove',
          danger: true,
          onConfirm: run,
        });
        if (!result.confirmed) return;
      } else {
        applyBtn.disabled = true;
        await run();
      }
      toast.success('The PIN codes were updated.');
      await reload();
      onChanged();
    } catch (error) {
      showMessage(userMessage(error));
    }
    applyBtn.disabled = false;
  });

  async function changeOne(row, action, button) {
    button.disabled = true;
    try {
      await adminShippingService.changePincodes({ pincodes: [String(row.pincode)], action });
      toast.success('PIN code updated.');
      await reload();
      onChanged();
    } catch (error) {
      toast.fromError(error);
      button.disabled = false;
    }
  }

  function buildTable() {
    table = createDataTable({
      caption: 'Serviceable PIN codes',
      searchLabel: 'Search PIN codes',
      searchPlaceholder: 'PIN, city or state',
      rowLabel: (row) => String(row.pincode || ''),
      columns: [
        { key: 'pincode', label: 'PIN code', render: (row) => String(row.pincode || '') },
        { key: 'city', label: 'City', render: (row) => row.city || '' },
        { key: 'state', label: 'State', render: (row) => row.state || '' },
        { key: 'zone', label: 'Zone', render: (row) => row.zone_name || zoneName(row.zone_id) },
        { key: 'cod', label: 'Cash on Delivery', render: (row) => badge(row.cod_available ? 'Allowed' : 'Not allowed', row.cod_available ? 'good' : 'neutral') },
        {
          key: 'actions',
          label: 'Actions',
          render: (row) => {
            const cod = h('button', { type: 'button', class: 'c-button c-button--secondary' }, row.cod_available ? 'Stop Cash on Delivery' : 'Allow Cash on Delivery');
            cod.addEventListener('click', () => changeOne(row, row.cod_available ? 'cod_off' : 'cod_on', cod));
            const del = h('button', { type: 'button', class: 'c-button c-button--danger' }, 'Remove');
            del.addEventListener('click', () => {
              confirmAction({
                title: 'Remove PIN code',
                message: `Remove PIN code ${row.pincode}? Customers there can no longer check out.`,
                confirmLabel: 'Remove',
                danger: true,
                onConfirm: () => adminShippingService.changePincodes({ pincodes: [String(row.pincode)], action: 'remove' }),
              }).then(async (result) => {
                if (!result.confirmed) return;
                toast.success('PIN code removed.');
                await reload();
                onChanged();
              });
            });
            return h('span', { class: 'a-shipping__row-actions' }, [cod, del]);
          },
        },
      ],
      filters: [
        { key: 'zone', label: 'Zone', type: 'select', options: [{ value: 'all', label: 'All zones' }, ...zoneOptions()] },
        { key: 'cod', label: 'Cash on Delivery', type: 'select', options: COD_FILTERS },
      ],
      emptyState: { title: 'No PIN codes found', message: 'Paste a list above and press Save PIN codes, or try a different search.' },
      fetchPage: async (query) => {
        const f = query.filters || {};
        const zone = f.zone && f.zone !== 'all' ? f.zone : null;
        const cod = f.cod === 'yes' ? 'cod' : f.cod === 'no' ? 'no_cod' : 'all';
        return adminShippingService.listPincodes({ search: query.search, zoneId: zone, cod, page: query.page, pageSize: query.pageSize });
      },
    });
    return table;
  }

  tableHost = h('div', { class: 'a-shipping__table' });
  tableHost.append(buildTable().el);

  const el = h('div', { class: 'a-shipping__pins' }, [
    h('h2', { class: 'a-orders__subheading' }, 'Serviceable PIN codes'),
    h('p', { class: 'a-orders__hint' }, 'Customers can check out only if their PIN code is on this list. Add many at once by pasting them.'),
    h('div', { class: 'a-shipping__pair' }, [zoneField.el, stateField.el]),
    listLabel,
    textarea,
    listHint,
    listError,
    preview,
    message,
    h('div', { class: 'a-orders__toolbar' }, [saveBtn]),
    h('div', { class: 'a-shipping__pair' }, [actionField.el, h('div', { class: 'a-shipping__apply' }, [applyBtn])]),
    tableHost,
  ]);
  renderPreview();

  return {
    el,
    reload,
    setZones(next) {
      zoneList = Array.isArray(next) ? next : [];
      zoneField.setOptions?.(zoneOptions());
    },
  };
}

// END OF FILE
