// @path: src/admin/components/date-range-picker.js
/**
 * date-range-picker.js (PLAN_P7 023): preset list (today, last 7 days, ...) plus a custom range, over src/admin/lib/date-range.js.
 * Days are calendar days in India (Asia/Kolkata), both ends included. A custom range is checked (no future dates,
 * end not before start, at most 366 days) before onChange runs.
 *
 *   const picker = createDateRangePicker({ preset: 'last_30_days', onChange: ({ range, previous }) => reload(range, previous) });
 */
import { createFormField } from '../../components/form-field.js';
import { h } from '../../core/dom.js';
import { dayCount, previousPeriod, resolvePreset, validateCustomRange } from '../lib/date-range.js';
import '../../styles/components/basics.css';
import '../../styles/admin/date-range-picker.css';

const LABELS = Object.freeze({
  today: 'Today',
  last_7_days: 'Last 7 days',
  last_30_days: 'Last 30 days',
  this_month: 'This month',
  last_month: 'Last month',
  custom: 'Custom range',
});

function niceDay(day) {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/**
 * @param {{ preset?: string, range?: { from: string, to: string }, label?: string, now?: Date,
 *           onChange?: (value: { preset: string, range: { from: string, to: string }, previous: { from: string, to: string } | null }) => void }} [options]
 * @returns {{ el: HTMLElement, getValue: () => { preset: string, range: { from: string, to: string }, previous: object|null }, setPreset: (preset: string) => void }}
 */
export function createDateRangePicker({ preset = 'last_30_days', range, label = 'Date range', now = new Date(), onChange } = {}) {
  let current = { preset: LABELS[preset] ? preset : 'last_30_days', range: null };
  current.range = range && preset === 'custom' ? range : resolvePreset(current.preset === 'custom' ? 'last_30_days' : current.preset, now);

  const presetField = createFormField({
    label,
    name: 'date_preset',
    as: 'select',
    value: current.preset,
    options: Object.entries(LABELS).map(([value, text]) => ({ value, label: text })),
    onInput: (value) => choosePreset(value),
  });
  const fromField = createFormField({ label: 'From', name: 'date_from', type: 'date', value: current.range.from });
  const toField = createFormField({ label: 'To', name: 'date_to', type: 'date', value: current.range.to });
  const todayDay = resolvePreset('today', now).to;
  fromField.control.max = todayDay;
  toField.control.max = todayDay;
  const apply = h('button', { type: 'button', class: 'c-button c-button--secondary', onClick: applyCustom }, 'Apply');
  const customBox = h('div', { class: 'a-range__custom' }, [fromField.el, toField.el, apply]);
  customBox.hidden = current.preset !== 'custom';
  const summary = h('p', { class: 'a-range__summary', role: 'status' });
  const el = h('div', { class: 'a-range' }, [presetField.el, customBox, summary]);

  function value() {
    return { preset: current.preset, range: current.range, previous: previousPeriod(current.range) };
  }

  function show() {
    const days = dayCount(current.range);
    summary.textContent = `${niceDay(current.range.from)} to ${niceDay(current.range.to)} (${days} ${days === 1 ? 'day' : 'days'})`;
  }

  function choosePreset(next) {
    if (next === 'custom') {
      current = { preset: 'custom', range: current.range };
      customBox.hidden = false;
      fromField.setValue(current.range.from);
      toField.setValue(current.range.to);
      fromField.control.focus();
      return;
    }
    const resolved = resolvePreset(next, now);
    if (!resolved) return;
    current = { preset: next, range: resolved };
    customBox.hidden = true;
    show();
    onChange?.(value());
  }

  function applyCustom() {
    fromField.setError(null);
    toField.setError(null);
    const result = validateCustomRange(fromField.getValue(), toField.getValue(), now);
    if (!result.ok) {
      (fromField.getValue() ? toField : fromField).setError(result.error);
      return;
    }
    current = { preset: 'custom', range: result.range };
    show();
    onChange?.(value());
  }

  show();
  return {
    el,
    getValue: value,
    setPreset(next) {
      if (!LABELS[next] || next === 'custom') return;
      presetField.setValue(next);
      choosePreset(next);
    },
  };
}

// END OF FILE
