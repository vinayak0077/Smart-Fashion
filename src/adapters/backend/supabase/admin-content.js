// @path: src/adapters/backend/supabase/admin-content.js
/**
 * Content management for the admin (PLAN_P8_content 008): articles, content pages, homepage sections, banners and
 * announcement bars. Every call goes through the database functions of migration 20261111001100; they check
 * content.manage and the second factor themselves, check links, images and states, and write the audit rows.
 * The `kind` is one of: article | page | section | banner | announcement.
 * `data` for a save uses the REAL column names (see the header of the migration); the service maps form names to them.
 * Merged into the `auth` repository in ./index.js (same pattern as admin-reviews.js).
 * Errors: unwrapCatalog() (./admin-catalog-errors.js) translates the database messages.
 */
import { getClient } from './client.js';
import { unwrapCatalog } from './admin-catalog-errors.js';

const SORT_FIELDS = ['updated_at', 'title', 'status', 'publish_at', 'sort_order'];
const FILTERS = ['all', 'draft', 'published', 'archived', 'scheduled', 'active', 'inactive'];
const COUNT_KEYS = ['all', 'draft', 'published', 'archived', 'scheduled', 'active', 'inactive'];
const EMPTY_COUNTS = Object.fromEntries(COUNT_KEYS.map((k) => [k, 0]));

function toListArgs(query = {}) {
  return {
    search: String(query.search || '').slice(0, 80),
    filter: FILTERS.includes(query.filter) ? query.filter : 'all',
    sort: SORT_FIELDS.includes(query.sort?.field) ? query.sort.field : 'updated_at',
    direction: query.sort?.direction === 'asc' ? 'asc' : 'desc',
    page: Math.max(Number(query.page) || 1, 1),
    page_size: Math.min(Math.max(Number(query.pageSize) || 25, 1), 200),
  };
}

export function createAdminContentRepository() {
  return {
    /**
     * One page of items of one kind (no long text). Common row fields: id, title, slug, status, publish_at, sort_order,
     * updated_at, created_at, version, is_scheduled; plus fields of the kind (see the views in the migration).
     * @returns {Promise<{ total: number, counts: Record<string, number>, rows: object[] }>}
     */
    async listAdminContent(kind, query = {}) {
      const data = unwrapCatalog(
        await getClient().rpc('admin_content_list', { p_kind: kind, p_query: toListArgs(query) }),
      );
      return { total: data?.total ?? 0, counts: { ...EMPTY_COUNTS, ...(data?.counts || {}) }, rows: data?.rows ?? [] };
    },

    /** One item in full (with its version). @returns {Promise<object|null>} */
    async getAdminContent(kind, id) {
      const data = unwrapCatalog(await getClient().rpc('admin_content_get', { p_kind: kind, p_id: id }));
      return data?.item ?? null;
    },

    /**
     * Create (id empty) or edit one item. Does not change the state (new items start as draft).
     * @returns {Promise<{ id: string, kind: string, created: boolean, version: number }>}
     * @throws {AppError} VALIDATION_FAILED, FORBIDDEN, NOT_FOUND, CONFLICT_VERSION
     */
    async saveAdminContent({ kind, id = null, data = {}, expectedVersion = null }) {
      return unwrapCatalog(
        await getClient().rpc('admin_content_save', {
          p_kind: kind,
          p_id: id,
          p_data: data,
          p_expected_version: expectedVersion,
        }),
      );
    },

    /**
     * Publish, unpublish (to draft) or archive an article, page, section or banner. Only an article may carry a
     * future `publishAt` (ISO text): it is then scheduled.
     * @returns {Promise<{ id: string, kind: string, from_status: string, status: string, changed: boolean, scheduled: boolean, version: number }>}
     */
    async setAdminContentState({ kind, id, to, publishAt = null, expectedVersion = null }) {
      return unwrapCatalog(
        await getClient().rpc('admin_content_set_state', {
          p_kind: kind,
          p_id: id,
          p_to: to,
          p_publish_at: publishAt,
          p_expected_version: expectedVersion,
        }),
      );
    },

    /** Switch an announcement bar on or off. @returns {Promise<{ id: string, is_active: boolean, changed: boolean, version: number }>} */
    async setAdminAnnouncementActive({ id, active, expectedVersion = null }) {
      return unwrapCatalog(
        await getClient().rpc('admin_content_set_active', {
          p_id: id,
          p_active: Boolean(active),
          p_expected_version: expectedVersion,
        }),
      );
    },

    /** Save a new order for sections, banners or announcement bars: `ids` in the wanted order. @returns {Promise<{ kind: string, count: number }>} */
    async reorderAdminContent({ kind, ids }) {
      return unwrapCatalog(await getClient().rpc('admin_content_reorder', { p_kind: kind, p_ids: ids }));
    },

    /** Delete an item that is not published / switched on and not used in a menu. @returns {Promise<{ id: string, kind: string, deleted: boolean }>} */
    async deleteAdminContent({ kind, id, expectedVersion = null }) {
      return unwrapCatalog(
        await getClient().rpc('admin_content_delete', { p_kind: kind, p_id: id, p_expected_version: expectedVersion }),
      );
    },
  };
}

// END OF FILE
