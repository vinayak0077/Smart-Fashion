// @path: src/admin/components/coupon-form.js
/**
 * Coupon form (PLAN_P8_coupons 012): every coupon setting in plain words, with a live summary of what the coupon will do.
 * The browser only checks and explains (coupon-model.js). The database decides the real discount and checks every save again.
 * createCouponForm({ initial?, codeLocked? }) -> { el, getForm(), setErrors(errors), focusFirst() }
 *   getForm() returns the TEXT values adminCouponService.save({ form }) expects. Times are typed in India time.
 *   setErrors({ field: message }) shows messages under the fields; it returns true when at least one field matched.
 */
import { createFormField } from '../../components/form-field.js';
import { h } from '../../core/dom.js';
import {
  CODE_MAX,
  COUPON_TYPE_LABELS,
  couponSummary,
  couponWarnings,
  DESCRIPTION_MAX,
  formFromRow,
  validateCoupon,
} from '../lib/coupon-model.js';
import '../../styles/components/basics.css';
import '../../styles/admin/coupons.css';

function checkbox({ name, label, hint, checked, onChange }) {
  const input = h('input', { type: 'checkbox', name });
  input.checked = Boolean(checked);
  input.addEventListener('change', onChange);
  const text = h('span', { class: 'a-coupons__check-text' }, [h('span', {}, label), hint ? h('span', { class: 'a-coupons__check-hint' }, hint) : null]);
  return { input, el: h('label', { class: 'a-coupons__check' }, [input, text]) };
}

/**
 * @param {{ initial?: object|null, codeLocked?: boolean }} [options]  initial = a coupon row from the service (or null for a new coupon)
 */
export function createCouponForm({ initial = null, codeLocked = false } = {}) {
  const start = formFromRow(initial);
  const summaryEl = h('p', { class: 'a-coupons__summary', 'aria-live': 'polite' });
  const warningsEl = h('ul', { class: 'a-coupons__warnings' });
  warningsEl.hidden = true;

  function getForm() {
    const type = fields.type.getValue();
    return {
      code: fields.code.getValue(),
      description: fields.description.getValue(),
      type,
      percent: type === 'percent' ? fields.percent.getValue() : '',
      amount: type === 'fixed' ? fields.amount.getValue() : '',
      min_order: fields.min_order.getValue(),
      max_discount: type === 'percent' ? fields.max_discount.getValue() : '',
      starts_at: fields.starts_at.getValue(),
      ends_at: fields.ends_at.getValue(),
      usage_limit: fields.usage_limit.getValue(),
      per_user_limit: fields.per_user_limit.getValue(),
      first_order_only: firstOrder.input.checked,
      excludes_discounted_items: excludeSale.input.checked,
      is_active: active.input.checked,
    };
  }

  function refresh() {
    const type = fields.type.getValue();
    fields.percent.el.hidden = type !== 'percent';
    fields.max_discount.el.hidden = type !== 'percent';
    fields.amount.el.hidden = type !== 'fixed';
    const check = validateCoupon(getForm());
    if (check.ok) {
      summaryEl.textContent = couponSummary(check.value);
      const warnings = couponWarnings(check.value);
      warningsEl.replaceChildren(...warnings.map((w) => h('li', {}, w)));
      warningsEl.hidden = warnings.length === 0;
    } else {
      summaryEl.textContent = 'Fill in the coupon details to see, in plain words, what this coupon will do.';
      warningsEl.replaceChildren();
      warningsEl.hidden = true;
    }
  }

  const fields = {
    code: createFormField({
      label: 'Coupon code',
      name: 'code',
      required: true,
      maxlength: CODE_MAX,
      autocomplete: 'off',
      value: start.code,
      disabled: codeLocked,
      hint: codeLocked ? 'This coupon has been used, so its code cannot change. Switch it off and make a new one instead.' : 'What customers type at checkout. Letters, numbers, hyphen and underscore. Saved in capitals.',
      onInput: refresh,
    }),
    description: createFormField({ label: 'Note for staff (optional)', name: 'description', maxlength: DESCRIPTION_MAX, value: start.description, hint: 'Customers do not see this.', onInput: refresh }),
    type: createFormField({
      label: 'Type of discount',
      name: 'type',
      as: 'select',
      required: true,
      value: start.type,
      options: Object.entries(COUPON_TYPE_LABELS).map(([value, label]) => ({ value, label })),
      onInput: refresh,
    }),
    percent: createFormField({ label: 'Percentage off', name: 'percent', inputmode: 'decimal', autocomplete: 'off', value: start.percent, hint: 'For example 10 or 12.5', onInput: refresh }),
    amount: createFormField({ label: 'Amount off (Rs)', name: 'amount', inputmode: 'decimal', autocomplete: 'off', value: start.amount, hint: 'For example 200 or 199.50', onInput: refresh }),
    min_order: createFormField({ label: 'Minimum order (Rs)', name: 'min_order', inputmode: 'decimal', autocomplete: 'off', value: start.min_order, hint: 'Leave empty for no minimum.', onInput: refresh }),
    max_discount: createFormField({ label: 'Maximum discount (Rs)', name: 'max_discount', inputmode: 'decimal', autocomplete: 'off', value: start.max_discount, hint: 'Caps a percentage coupon. Leave empty for no cap.', onInput: refresh }),
    starts_at: createFormField({ label: 'Starts (India time)', name: 'starts_at', type: 'datetime-local', value: start.starts_at, hint: 'Leave empty to start straight away.', onInput: refresh }),
    ends_at: createFormField({ label: 'Ends (India time)', name: 'ends_at', type: 'datetime-local', value: start.ends_at, hint: 'Leave empty for no end date.', onInput: refresh }),
    usage_limit: createFormField({ label: 'Total uses allowed', name: 'usage_limit', inputmode: 'numeric', autocomplete: 'off', value: start.usage_limit, hint: 'Leave empty for no limit.', onInput: refresh }),
    per_user_limit: createFormField({ label: 'Uses per customer', name: 'per_user_limit', inputmode: 'numeric', autocomplete: 'off', value: start.per_user_limit, hint: 'Leave empty for no limit.', onInput: refresh }),
  };

  const firstOrder = checkbox({ name: 'first_order_only', label: "First order only", hint: "Only customers placing their first order can use it.", checked: start.first_order_only, onChange: refresh });
  const excludeSale = checkbox({ name: 'excludes_discounted_items', label: 'Not on sale items', hint: 'Items that already have a sale price are left out of the discount.', checked: start.excludes_discounted_items, onChange: refresh });
  const active = checkbox({ name: 'is_active', label: 'Coupon is switched on', hint: 'Switch off to stop it working without deleting it.', checked: start.is_active, onChange: refresh });

  const group = (title, children) =>
    h('fieldset', { class: 'a-coupons__group' }, [h('legend', { class: 'a-coupons__legend' }, title), ...children]);

  const form = h('div', { class: 'a-coupons__form' }, [
    fields.code.el,
    fields.description.el,
    group('Discount', [fields.type.el, fields.percent.el, fields.amount.el, fields.max_discount.el, fields.min_order.el]),
    group('When it works', [h('div', { class: 'a-coupons__pair' }, [fields.starts_at.el, fields.ends_at.el])]),
    group('Limits', [h('div', { class: 'a-coupons__pair' }, [fields.usage_limit.el, fields.per_user_limit.el]), firstOrder.el, excludeSale.el]),
    active.el,
    h('h3', { class: 'a-orders__subheading' }, 'What this coupon does'),
    summaryEl,
    warningsEl,
  ]);
  refresh();

  return {
    el: form,
    getForm,
    setErrors(errors) {
      let matched = false;
      for (const [key, field] of Object.entries(fields)) {
        const message = errors && typeof errors[key] === 'string' ? errors[key] : null;
        field.setError(message);
        if (message) matched = true;
      }
      return matched;
    },
    focusFirst() {
      fields.code.control.focus();
    },
  };
}

// END OF FILE
