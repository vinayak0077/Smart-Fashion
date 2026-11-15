// @path: src/services/admin-payment-service.js
/**
 * adminPaymentService (PLAN_P8_payments 007): payments, refund records and Cash on Delivery reconciliation for the admin
 * (permissions payments.view and payments.reconcile, checked by the database). Pages call only this service. The database
 * repeats every rule. Payment status is never set here: it comes from the provider; staff can only reconcile Cash on Delivery.
 *   list(query)        -> { total, counts, rows }   query = { search, filters:{ status }, sortBy, sortDir, page, pageSize, from, to, includeDemo }
 *   exportRows(query)  -> rows (max 5000, same filters)
 *   get(id)            -> { payment, order, attempts, events, refunds, history }   (no raw webhook payload)
 *   summary({ from, to, includeDemo }) -> { collected_minor, online_collected_minor, cod_collected_minor, refunded_minor,
 *                                           net_minor, pending_minor, failed_count, payment_count }
 *   reconcile({ id, outcome, form:{ note, reference }, expectedVersion }) -> { id, status, version, changed }
 *   addNote({ id, form:{ note, reference } })  -> { id, event_id }
 * Validation failures throw VALIDATION_FAILED with details.errors = { field: message }.
 */
import { AppError } from '../core/errors.js';
import { getRepos } from '../repositories/registry.js';
import { PAYMENT_FILTERS, validatePaymentNote, withNet } from '../admin/lib/payment-model.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const OUTCOMES = ['collected', 'not_collected'];

function fail(errors, message) {
  const first = message || Object.values(errors || {})[0] || 'Please check the form.';
  throw new AppError('VALIDATION_FAILED', first, { errors: errors || {} });
}

function requireId(id) {
  if (!UUID.test(id || '')) fail({}, 'Choose a payment first.');
}

function checkDates(from, to) {
  if (from && !DATE.test(from)) fail({ from: 'Choose a valid start date.' });
  if (to && !DATE.test(to)) fail({ to: 'Choose a valid end date.' });
  if (from && to && from > to) fail({ to: 'The end date cannot be before the start date.' });
}

function toRepoQuery(query = {}) {
  const filters = query.filters || {};
  const wanted = filters.status ?? filters.filter ?? query.filter ?? 'all';
  const from = query.from || null;
  const to = query.to || null;
  checkDates(from, to);
  return {
    search: String(query.search || '').trim().slice(0, 80),
    filter: PAYMENT_FILTERS.includes(wanted) ? wanted : 'all',
    sortBy: query.sortBy,
    sortDir: query.sortDir,
    from,
    to,
    includeDemo: query.includeDemo === true,
    page: query.page,
    pageSize: query.pageSize,
  };
}

export const adminPaymentService = {
  async list(query = {}) {
    return getRepos().auth.listAdminPayments(toRepoQuery(query));
  },

  async exportRows(query = {}) {
    return getRepos().auth.exportAdminPayments(toRepoQuery(query));
  },

  async get(id) {
    requireId(id);
    return getRepos().auth.getAdminPayment(id);
  },

  async summary({ from = null, to = null, includeDemo = false } = {}) {
    checkDates(from, to);
    const data = await getRepos().auth.getAdminPaymentsSummary({ from, to, includeDemo: includeDemo === true });
    return withNet(data || {});
  },

  async reconcile({ id, outcome, form = {}, expectedVersion = null } = {}) {
    requireId(id);
    if (!OUTCOMES.includes(outcome)) fail({}, 'Choose collected or not collected.');
    if (!Number.isInteger(expectedVersion)) fail({}, 'Reload the payment before saving it.');
    const check = validatePaymentNote(form, { noteRequired: true });
    if (!check.ok) fail(check.errors);
    return getRepos().auth.reconcileAdminPayment({
      id,
      outcome,
      note: check.value.note,
      reference: check.value.reference || null,
      expectedVersion,
    });
  },

  async addNote({ id, form = {} } = {}) {
    requireId(id);
    const check = validatePaymentNote(form, { noteRequired: true });
    if (!check.ok) fail(check.errors);
    return getRepos().auth.addAdminPaymentNote({ id, note: check.value.note, reference: check.value.reference || null });
  },
};

// END OF FILE
