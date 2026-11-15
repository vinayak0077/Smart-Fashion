// @path: src/admin/pages/shipping.js
/**
 * Shipping (PLAN_P8_shipping 012): the Cash on Delivery charge, delivery zones, delivery rates and serviceable PIN codes.
 * Everything goes through adminShippingService; the database checks shipping.manage again and keeps the audit trail.
 * No shipping price is worked out here: quote_cart (database) stays the only place. Changing a rate never changes orders
 * already placed. The database refuses to delete the default zone or a zone that still has PIN codes; a rate can be deleted.
 */
import { toast } from '../../components/toast.js';
import { createFormField } from '../../components/form-field.js';
import { h } from '../../core/dom.js';
import { userMessage } from '../../core/errors.js';
import { adminShippingService } from '../../services/admin-shipping-service.js';
import { createAdminDrawer } from '../components/drawer.js';
import { confirmAction } from '../components/confirm-dialog.js';
import { createZoneForm } from '../components/zone-form.js';
import { createRateForm } from '../components/rate-form.js';
import { createPincodePanel } from '../components/pincode-panel.js';
import { describeRate, formatRupees, minorToRupees, sortRates } from '../lib/shipping-model.js';
import { initAdminPage } from '../guard.js';
import { mountAdminLayout } from '../layout.js';
import '../../styles/components/basics.css';
import '../../styles/admin/orders.css';
import '../../styles/admin/shipping.css';

function versionOf(row) {
  const n = Number(row?.version);
  return Number.isFinite(n) && row?.version !== null && row?.version !== undefined ? n : null;
}

function badge(text, tone) {
  return h('span', { class: `a-orders__badge a-orders__badge--${tone}` }, text);
}

function codMinor(cod) {
  if (typeof cod === 'number') return cod;
  if (cod && typeof cod === 'object') {
    const n = Number(cod.value ?? cod.cod_charge_minor ?? 0);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

async function main() {
  const ctx = await initAdminPage();
  if (!ctx) return;
  const layout = mountAdminLayout({ ctx, title: 'Shipping' });

  let data = { zones: [], rates: [], cod: null, pincode_total: 0 };
  let drawer = null;
  let pincodes = null;

  const codHost = h('section', { class: 'a-orders__block' });
  const zonesHost = h('section', { class: 'a-orders__block' });
  const ratesHost = h('section', { class: 'a-orders__block' });
  const pinHost = h('section', { class: 'a-orders__block' });
  const status = h('p', { class: 'a-orders__status', role: 'status' });

  function ensureDrawer() {
    if (!drawer) drawer = createAdminDrawer({ title: 'Shipping' });
    if (!drawer.el.isConnected) document.body.append(drawer.el);
    return drawer;
  }

  const zoneName = (id) => data.zones.find((z) => z.id === id)?.name || '';

  async function refresh() {
    data = await adminShippingService.overview();
    data.zones = Array.isArray(data.zones) ? data.zones : [];
    data.rates = Array.isArray(data.rates) ? data.rates : [];
    renderCod();
    renderZones();
    renderRates();
    if (pincodes) pincodes.setZones(data.zones);
  }

  function renderCod() {
    const field = createFormField({
      label: 'Extra charge for Cash on Delivery (Rs)',
      name: 'cod_charge',
      inputmode: 'decimal',
      autocomplete: 'off',
      value: minorToRupees(codMinor(data.cod)),
      hint: 'Added to the order when the customer pays on delivery. 0 means no extra charge. The server adds it at checkout.',
    });
    const save = h('button', { type: 'button', class: 'c-button c-button--primary' }, 'Save charge');
    save.addEventListener('click', async () => {
      save.disabled = true;
      field.setError(null);
      try {
        await adminShippingService.saveCodCharge({ form: { cod_charge: field.getValue() }, expectedVersion: versionOf(data.cod) });
        toast.success('Cash on Delivery charge saved.');
        await refresh();
      } catch (error) {
        const msg = error?.details?.errors?.cod_charge;
        if (msg) field.setError(msg);
        else toast.fromError(error);
      }
      save.disabled = false;
    });
    codHost.replaceChildren(h('h2', { class: 'a-orders__subheading' }, 'Cash on Delivery charge'), field.el, h('div', { class: 'a-orders__toolbar' }, [save]));
  }

  async function openZoneEditor(zone) {
    const form = createZoneForm({ initial: zone || null });
    const message = h('p', { class: 'a-orders__message', role: 'alert' });
    message.hidden = true;
    const cancel = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Cancel');
    const save = h('button', { type: 'button', class: 'c-button c-button--primary' }, zone ? 'Save changes' : 'Create zone');
    const d = ensureDrawer();
    d.setTitle(zone ? `Edit ${zone.name}` : 'New zone');
    d.setBody(h('div', { class: 'a-shipping__drawer' }, [message, form.el]));
    d.setActions([cancel, save]);
    cancel.addEventListener('click', () => d.close());
    save.addEventListener('click', async () => {
      message.hidden = true;
      save.disabled = true;
      try {
        const result = await adminShippingService.saveZone({ id: zone?.id || null, expectedVersion: zone ? versionOf(zone) : null, form: form.getForm() });
        d.close();
        toast.success(result?.created ? 'Zone created.' : 'Zone saved.');
        await refresh();
      } catch (error) {
        const matched = form.setErrors(error?.details?.errors);
        message.textContent = matched ? 'Please fix the fields marked in the form.' : userMessage(error);
        message.hidden = false;
      }
      save.disabled = false;
    });
    d.open();
  }

  async function openRateEditor(rate, presetZoneId) {
    const form = createRateForm({ initial: rate || null, zones: data.zones, zoneId: presetZoneId || null });
    const message = h('p', { class: 'a-orders__message', role: 'alert' });
    message.hidden = true;
    const cancel = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Cancel');
    const save = h('button', { type: 'button', class: 'c-button c-button--primary' }, rate ? 'Save changes' : 'Create rate');
    const d = ensureDrawer();
    d.setTitle(rate ? 'Edit delivery rate' : 'New delivery rate');
    d.setBody(h('div', { class: 'a-shipping__drawer' }, [message, form.el]));
    d.setActions([cancel, save]);
    cancel.addEventListener('click', () => d.close());
    save.addEventListener('click', async () => {
      message.hidden = true;
      save.disabled = true;
      try {
        const result = await adminShippingService.saveRate({ id: rate?.id || null, expectedVersion: rate ? versionOf(rate) : null, form: form.getForm() });
        d.close();
        toast.success(result?.created ? 'Rate created.' : 'Rate saved.');
        await refresh();
      } catch (error) {
        const matched = form.setErrors(error?.details?.errors);
        message.textContent = matched ? 'Please fix the fields marked in the form.' : userMessage(error);
        message.hidden = false;
      }
      save.disabled = false;
    });
    d.open();
  }

  async function toggle(kind, row, button) {
    const turnOn = row.is_active === false;
    button.disabled = true;
    try {
      const args = { id: row.id, active: turnOn, expectedVersion: versionOf(row) };
      if (kind === 'zone') await adminShippingService.setZoneActive(args);
      else await adminShippingService.setRateActive(args);
      toast.success(turnOn ? 'Switched on.' : 'Switched off.');
      await refresh();
    } catch (error) {
      toast.fromError(error);
      button.disabled = false;
    }
  }

  function askDelete(kind, row, name) {
    confirmAction({
      title: kind === 'zone' ? 'Delete zone' : 'Delete rate',
      message: kind === 'zone'
        ? `Delete ${name}? A zone that still has PIN codes, and the default zone, cannot be deleted. Orders already placed never change.`
        : `Delete ${name}? Customers in that zone will no longer be offered this delivery option. Orders already placed never change.`,
      confirmLabel: 'Delete',
      danger: true,
      onConfirm: () => (kind === 'zone' ? adminShippingService.removeZone(row.id) : adminShippingService.removeRate(row.id)),
    }).then(async (result) => {
      if (!result.confirmed) return;
      toast.success(kind === 'zone' ? 'Zone deleted.' : 'Rate deleted.');
      await refresh();
    });
  }

  function actions(kind, row, name, onEdit) {
    const edit = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Edit');
    edit.addEventListener('click', onEdit);
    const sw = h('button', { type: 'button', class: 'c-button c-button--secondary' }, row.is_active === false ? 'Switch on' : 'Switch off');
    sw.addEventListener('click', () => toggle(kind, row, sw));
    const items = [edit, sw];
    if (!(kind === 'zone' && row.is_default)) {
      const del = h('button', { type: 'button', class: 'c-button c-button--danger' }, 'Delete');
      del.addEventListener('click', () => askDelete(kind, row, name));
      items.push(del);
    }
    return h('div', { class: 'a-shipping__row-actions' }, items);
  }

  function renderZones() {
    const add = h('button', { type: 'button', class: 'c-button c-button--primary' }, 'New zone');
    add.addEventListener('click', () => openZoneEditor(null));
    const list = h(
      'ul',
      { class: 'a-shipping__list' },
      data.zones.map((z) => {
        const states = Array.isArray(z.states) && z.states.length ? z.states.join(', ') : z.is_default ? 'Everywhere else' : 'No states chosen';
        return h('li', { class: 'a-shipping__item' }, [
          h('div', { class: 'a-shipping__item-main' }, [
            h('strong', {}, z.name || 'Zone'),
            z.is_default ? badge('Default', 'warn') : null,
            badge(z.is_active === false ? 'Switched off' : 'On', z.is_active === false ? 'neutral' : 'good'),
            h('span', { class: 'a-shipping__sub' }, states),
          ]),
          actions('zone', z, z.name || 'this zone', () => openZoneEditor(z)),
        ]);
      }),
    );
    zonesHost.replaceChildren(
      h('h2', { class: 'a-orders__subheading' }, 'Delivery zones'),
      h('p', { class: 'a-orders__hint' }, 'A zone is a group of states with the same delivery prices. The default zone covers every state not listed elsewhere.'),
      h('div', { class: 'a-orders__toolbar' }, [add]),
      data.zones.length ? list : h('p', { class: 'a-orders__hint' }, 'No zones yet. Press New zone.'),
    );
  }

  function renderRates() {
    const add = h('button', { type: 'button', class: 'c-button c-button--primary' }, 'New rate');
    add.addEventListener('click', () => openRateEditor(null, null));
    const rates = sortRates(data.rates.map((r) => ({
      ...r,
      label: r.name,
      min_days: r.estimated_min_days,
      max_days: r.estimated_max_days,
    })), zoneName);
    const list = h(
      'ul',
      { class: 'a-shipping__list' },
      rates.map((r) => {
        const original = data.rates.find((x) => x.id === r.id) || r;
        return h('li', { class: 'a-shipping__item' }, [
          h('div', { class: 'a-shipping__item-main' }, [
            h('strong', {}, zoneName(r.zone_id) || 'Zone'),
            h('span', { class: 'a-shipping__sub' }, describeRate(r)),
          ]),
          actions('rate', original, 'this rate', () => openRateEditor(original, null)),
        ]);
      }),
    );
    ratesHost.replaceChildren(
      h('h2', { class: 'a-orders__subheading' }, 'Delivery rates'),
      h('p', { class: 'a-orders__hint' }, `Charge, free-delivery level and delivery days for each zone. Amounts like ${formatRupees(4900)} are shown as a preview: the server works out the real price at checkout.`),
      h('div', { class: 'a-orders__toolbar' }, [add]),
      data.rates.length ? list : h('p', { class: 'a-orders__hint' }, 'No rates yet. Add a zone first, then press New rate.'),
    );
  }

  layout.content.append(
    h('p', { class: 'a-orders__lead' }, 'Where you deliver and what it costs. Tracking numbers are added on each order. Changing a price here never changes orders already placed.'),
    status,
    codHost,
    zonesHost,
    ratesHost,
    pinHost,
  );

  try {
    await refresh();
    pincodes = createPincodePanel({ zones: data.zones, onChanged: () => refresh().catch(() => {}) });
    pinHost.replaceChildren(pincodes.el);
    await pincodes.reload();
  } catch (error) {
    status.textContent = `${userMessage(error)} Reload the page to try again.`;
  }
}

main();

// END OF FILE
