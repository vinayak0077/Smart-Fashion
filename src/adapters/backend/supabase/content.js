/**
 * ContentRepository (CONTRACTS section 5) on Supabase: homepage sections, banners, articles, navigation,
 * pages, announcement bars and public settings.
 *
 * Visitors only see published rows through RLS. Signed-in staff can also see drafts through their own
 * policies, so every query here asks for published rows explicitly: the storefront never shows a draft.
 * Markdown stays Markdown (body_md): the service renders and sanitizes it (CONTRACTS 6b rule 1).
 * getBanners is an addition to the contract list (DECISIONS_LOG P2-6).
 */
import { AppError } from '../../../core/errors.js';
import { getClient } from './client.js';
import { run, runWithCount, publicUrl, BUCKETS } from './query.js';

export const ARTICLE_PAGE_SIZE = 9;

const ARTICLE_LIST_COLUMNS = 'id, slug, title, excerpt, cover_image_path, cover_alt, label, featured_rank, publish_at, created_at';
const ARTICLE_FULL_COLUMNS = `${ARTICLE_LIST_COLUMNS}, body_md, seo_title, seo_description`;

function toArticle(row) {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    excerpt: row.excerpt ?? '',
    image_url: publicUrl(BUCKETS.content, row.cover_image_path),
    image_alt: row.cover_alt ?? '',
    label: row.label ?? null,
    featured_rank: row.featured_rank ?? null,
    published_at: row.publish_at ?? row.created_at,
    ...(row.body_md !== undefined
      ? { body_md: row.body_md, seo_title: row.seo_title ?? null, seo_description: row.seo_description ?? null }
      : {}),
  };
}

/** Builds the menu tree from flat rows (two levels are enough for the storefront). */
function buildTree(rows) {
  const nodes = new Map(
    rows.map((r) => [r.id, { id: r.id, label: r.label, link_url: r.link_url, open_in_new: r.open_in_new, children: [] }]),
  );
  const roots = [];
  for (const r of rows) {
    const node = nodes.get(r.id);
    const parent = r.parent_id ? nodes.get(r.parent_id) : null;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  return roots;
}

/** @returns {import('../../../repositories/types.js').ContentRepository} */
export function createContentRepository() {
  const client = () => getClient();

  return {
    async getHomepageSections(opts = {}) {
      const rows = await run(
        client().from('homepage_sections').select('id, type, config, sort_order').eq('status', 'published').order('sort_order'),
        opts.signal,
      );
      return (rows ?? []).map((r) => ({ id: r.id, type: r.type, config: r.config ?? {}, sort_order: r.sort_order }));
    },

    async getBanners(placement, opts = {}) {
      if (typeof placement !== 'string' || !placement) return [];
      const rows = await run(
        client()
          .from('banners')
          .select('id, placement, title, image_path, alt_text, link_url, sort_order')
          .eq('status', 'published')
          .eq('placement', placement)
          .order('sort_order'),
        opts.signal,
      );
      return (rows ?? []).map((r) => ({
        id: r.id,
        placement: r.placement,
        title: r.title ?? null,
        image_url: publicUrl(BUCKETS.content, r.image_path),
        alt: r.alt_text ?? '',
        link_url: r.link_url ?? null,
      }));
    },

    async getArticles(query = {}, opts = {}) {
      const { featured = false, page = 1 } = query ?? {};
      const current = Number.isInteger(page) && page >= 1 ? page : 1;
      const from = (current - 1) * ARTICLE_PAGE_SIZE;
      let q = client()
        .from('articles')
        .select(ARTICLE_LIST_COLUMNS, { count: 'exact' })
        .eq('status', 'published')
        .is('deleted_at', null);
      if (featured) {
        q = q.not('featured_rank', 'is', null).order('featured_rank', { ascending: true });
      } else {
        q = q.order('publish_at', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false });
      }
      const { data, count } = await runWithCount(q.range(from, from + ARTICLE_PAGE_SIZE - 1), opts.signal);
      return {
        items: data.map(toArticle),
        page: current,
        pageCount: Math.max(1, Math.ceil(count / ARTICLE_PAGE_SIZE)),
        total: count,
      };
    },

    async getArticleBySlug(slug, opts = {}) {
      if (typeof slug !== 'string' || !slug) throw new AppError('NOT_FOUND');
      const row = await run(
        client().from('articles').select(ARTICLE_FULL_COLUMNS).eq('slug', slug).eq('status', 'published').is('deleted_at', null),
        opts.signal,
        'maybe',
      );
      if (!row) throw new AppError('NOT_FOUND');
      return toArticle(row);
    },

    async getNavigation(menuKey, opts = {}) {
      if (typeof menuKey !== 'string' || !menuKey) return [];
      const menu = await run(client().from('navigation_menus').select('id').eq('key', menuKey), opts.signal, 'maybe');
      if (!menu) return [];
      const rows = await run(
        client()
          .from('navigation_items')
          .select('id, parent_id, label, link_url, open_in_new, sort_order')
          .eq('menu_id', menu.id)
          .eq('is_active', true)
          .order('sort_order'),
        opts.signal,
      );
      return buildTree(rows ?? []);
    },

    async getPage(slug, opts = {}) {
      if (typeof slug !== 'string' || !slug) throw new AppError('NOT_FOUND');
      const row = await run(
        client()
          .from('content_pages')
          .select('id, slug, kind, title, body_md, seo_title, seo_description, updated_at')
          .eq('slug', slug)
          .eq('status', 'published')
          .is('deleted_at', null),
        opts.signal,
        'maybe',
      );
      if (!row) throw new AppError('NOT_FOUND');
      return {
        id: row.id,
        slug: row.slug,
        kind: row.kind,
        title: row.title,
        body_md: row.body_md ?? '',
        seo_title: row.seo_title ?? null,
        seo_description: row.seo_description ?? null,
        updated_at: row.updated_at,
      };
    },

    async getAnnouncements(opts = {}) {
      const rows = await run(
        client().from('announcement_bars').select('id, message, link_url, sort_order').eq('is_active', true).order('sort_order'),
        opts.signal,
      );
      return (rows ?? []).map((r) => ({ id: r.id, message: r.message, link_url: r.link_url ?? null }));
    },

    async getPublicSettings(opts = {}) {
      const rows = await run(client().from('settings_public').select('key, value'), opts.signal);
      return Object.fromEntries((rows ?? []).map((r) => [r.key, r.value]));
    },
  };
}

// END OF FILE
