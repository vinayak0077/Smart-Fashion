// @path: src/services/admin-coupon-service.js
/**
 * adminCouponService (PLAN_P8_coupons 007): coupons for the admin (permission coupons.manage, checked by the database).
 * Pages call only this service. The database repeats every rule. No discount is calculated here: quote_cart is the only place.
 *   list(query)       -> { total, counts, rows }   query = toQuery(state) from table-state.js or { search, filter, sort, page, pageSize }
 *   exportRows(query) -> rows (at most 5000); the page makes the CSV text (coupons-csv.js)
 *   get(id)           -> { coupon, usage, recent }
 *   save({ id?, expectedVersion?, form }) -> { id, version, created }   form = the text values of the coupon form
 *                       throws VALIDATION_FAILED with details.errors = { field: message } (keys of validateCoupon)
 *   setActive({ id, active, expectedVersion? }) -> { id, is_active, version, changed }
 *   remove(id)        -> { id, deleted }   refused by the database when the coupon was ever used
 */
import { AppError } from '../core/errors.js';
import { getRepos } from '../repositories/registry.js';
import { sanitizeSearch } from '../admin/lib/audit-model.js';
import { cleanFilter, cleanSortField, validateCoupon } from '../admin/lib/coupon-model.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function fail(errors, message) {
  const first = message || Object.values(errors || {})[0] || 'Please check the form.';
  throw new AppError('VALIDATION_FAILED', first, { errors: errors || {} });
}

function requireCoupon(id) {
  if (!UUID.test(id || '')) fail({}, 'Choose a coupon first.');
}

function cleanQuery(query = {}) {
  const filter = query.filter ?? query.filters?.status ?? query.filters?.filter;
  const field = query.sort?.field ?? query.sortBy;
  const direction = query.sort?.direction ?? query.sortDir;
  return {
    search: sanitizeSearch(query.search || ''),
    filter: cleanFilter(filter),
    sort: { field: cleanSortField(field), direction: direction === 'asc' ? 'asc' : 'desc' },
    page: query.page,
    pageSize: query.pageSize,
  };
}

export const adminCouponService = {
  async list(query = {}) {
    return getRepos().auth.listAdminCoupons(cleanQuery(query));
  },

  async exportRows(query = {}) {
    return getRepos().auth.exportAdminCoupons(cleanQuery(query));
  },

  async get(id) {
    requireCoupon(id);
    return getRepos().auth.getAdminCoupon(id);
  },

  async save({ id = null, expectedVersion = null, form } = {}) {
    if (id) {
      requireCoupon(id);
      if (!Number.isInteger(expectedVersion)) fail({}, 'Reload the coupon before saving it.');
    }
    const check = validateCoupon(form);
    if (!check.ok) fail(check.errors);
    return getRepos().auth.saveAdminCoupon({ id: id || null, expectedVersion: id ? expectedVersion : null, value: check.value });
  },

  async setActive({ id, active, expectedVersion = null } = {}) {
    requireCoupon(id);
    if (typeof active !== 'boolean') fail({}, 'Choose on or off.');
    return getRepos().auth.setAdminCouponActive({ id, active, expectedVersion });
  },

  async remove(id) {
    requireCoupon(id);
    return getRepos().auth.deleteAdminCoupon(id);
  },
};

// END OF FILE
