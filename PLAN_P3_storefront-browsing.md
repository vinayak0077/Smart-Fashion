# PLAN P3: storefront browsing (Phase 3)

Scope: PART 4 Phase 3 DO list: navbar/footer polish with data-driven menus -> Home -> Category/Collection/Shop/Search (one listing module) -> Product page -> Articles index + detail -> 404.
NOT in scope: cart/checkout pages (Phase 4-5), account, review submission (Phase 6), SEO injection and JSON-LD (Phase 9), final product card design (discussed later), live search suggestions (optional, later).
Marker for finished files: "// END OF FILE" (JS), "/* END OF FILE */" (CSS), "<!-- END OF FILE -->" (HTML). `.md` notes files have no marker.
Honest limit: no browser, database or Supabase in my workspace. Files count as "written", not "passed", until you run `npm test`, `npm run lint` and the page checks I give you.
Needs from you (placeholders until then): hero photographs (desktop, tablet, mobile crops) in `public/brand/`; menus and settings (DECISIONS_LOG P2-22) are seeded by demo seed 005.
Resume note (6 Nov 2026, later): 032, 033, 039 written. main.css (033) does NOT yet import pages/product.css: add that line when 028 is built. product.js was not uploaded, so 028 waits for it.
Resume note (6 Nov 2026): 029, 030, 031 and 038 ticked because the owner reported receiving share-links.js, articles.html/.js/.css, article.html/.js and article-card.js from the previous chat. They were NOT uploaded this session, so I could not check their END OF FILE markers. 028 (product.css) is still not done. Before 028 I need: product.html, src/pages/product.js, src/pages/lib/product-gallery.js, src/components/buy-box.css, lightbox.css, faq-accordion.css, reviews-section.css. Before 032/033: src/pages/home.js, src/styles/main.css, 404.html (if it exists).
Resume note (5 Nov 2026): 024, 025, 026 ticked because the owner reported saving size-guide.js, faq-accordion.js/.css and reviews-section.js/.css. I could not re-check their END OF FILE markers (not uploaded this session).
Needed before 027 (page wiring): src/components/buy-box.js, lightbox.js, size-guide.js, faq-accordion.js, reviews-section.js, src/pages/lib/variant-select.js, src/services/product-service.js, review-service.js, index.html (my 007 version), shop.html, src/pages/shop.js (initPage pattern), src/core/bootstrap.js, routes.config.js, vite.config.js.
Batch 2 and 3 uploads: catalog.js and product-service.js were received and edited (008 done).
Needed before 011 (so my components match your code): `src/core/dom.js`, `src/components/product-card.js`, `src/components/drawer.js`, `src/components/modal.js`, `src/core/format.js` (or money.js), `src/core/events.js`, and `src/styles/components/product-card.css`.
Needed before 015-018 (page HTML + scripts): `index.html` (my 007 version, to copy its structure), the current `shop.html`, `routes.config.js`, `vite.config.js` (page list), and `src/core/bootstrap.js`. (014 used what you uploaded plus the notes: states.js, pagination.js, wishlist-service.js. Not seen by me: if Vite says one of those files or names is wrong, send me a screenshot.) Earlier list for 014 (done): `src/services/cart-service.js` (or wherever cartService lives), `src/services/wishlist-service.js`, `src/components/load-more.js`, `src/components/states.js` (emptyState, errorState, skeleton), `src/core/router.js`, `src/core/errors.js`, `src/pages/home.js` (for the initPage pattern) and `src/core/a11y.js`.
Decisions to log in DECISIONS_LOG at 034: P3-16 filter panel and quick add use plain radio/checkbox groups built in the component (no dependency on the Phase 2 selector files); P3-17 quick add and filter panel take their services as arguments, so they hold no data code; P3-18 no filter counts in the panel (only values that exist); P3-19 wide-screen breakpoint for the sidebar is 64em, shared by filter-panel.js and listing.css; P3-20 listing.js filter/sort changes add a history entry, load more only rewrites ?page= (replaceState); a shared ?page=N link loads pages 1..N; P3-21 listing.js does not import listing.css: main.css imports it in 033; P3-22 search mode has no sort and no filters (productService.search takes only q and page); P3-23 collection aliases /new-arrivals, /sale, /trending, /featured use the route name as the collection slug; P3-10 fit filter reads products.fit by exact match; P3-11 getFilterOptions is scoped to the category/collection, same 500-product cap, price range in minor units; P3-12 URL min/max are whole rupees (x100 in state); P3-13 ?page=N means show pages 1..N (load more); P3-14 productService.getFilterOptions returns empty options if a repository lacks it (memory adapter); P3-15 supabase.js storage adapter imports fixed (client/errors from ../backend/supabase/).
CONTRACTS to update at 034: listProducts filters gain `fit?: string[]`; productService and CatalogRepository gain getFilterOptions(scope).

## Batch 1 (Home)
- [x] 001 | scripts/check-assets.mjs | `npm run check:assets`: build fails if hero images are missing (5.1 additions)
- [x] 002 | src/components/hero.js + src/styles/components/hero.css | hero: <picture> crops, scrim, fetchpriority, "Fashion as a Class", dev-only placeholder
- [x] 003 | src/components/editorial-feed.js + src/styles/components/editorial-feed.css | Exploring feed: featured_rank first then newest, labels, balanced for 1/2/3/8 articles
- [x] 004 | src/components/announcement-bar.js + src/styles/components/announcement-bar.css | optional bar above the navbar
- [x] 005 | src/components/home-sections.js | registry: section type -> renderer + config check (hero, exploring, featured_collection, banner, new_arrivals)
- [x] 006 | src/pages/home.js | initPage, load homepage_sections, render in order, mark hero for the navbar
- [x] 007 | index.html + src/styles/pages/home.css | replace the placeholder page

## Batch 2 (Shop, Category, Collection, Search: one listing module)
- [x] 008 | catalog.js + product-service.js (edit, uploaded by you) | add "fit" filter and getFilterOptions (sizes, colors, fits, price range) (D28)
- [x] 009 | src/pages/lib/listing-state.js | pure: query string <-> filters, sort, page (D33)
- [x] 010 | tests/unit/listing-state.test.js | tests for 009
- [x] 011 | src/components/listing-toolbar.js + css | count "24 of 112", sort select, filter button
- [x] 012 | src/components/filter-panel.js + css | price, size, color, fit, availability; drawer on mobile; clear filters
- [x] 013 | src/components/quick-add.js + css | size/color chooser, never adds an unspecified variant
- [x] 014 | src/pages/lib/listing.js | shared module: fetch with AbortController, load more, ?page=, loading/empty/error, hearts
- [x] 015 | shop.html + src/pages/shop.js | /shop
- [x] 016 | category.html + src/pages/category.js | /category/:slug (breadcrumbs, banner, description, not-found state)
- [x] 017 | collection.html + src/pages/collection.js | /collections/:slug and aliases
- [x] 018 | search.html + src/pages/search.js | /search?q= (escaped echo, zero-result state)
- [x] 019 | src/styles/pages/listing.css | listing layout

## Batch 3 (Product page)
- [x] 020 | src/pages/lib/variant-select.js | pure: color/size/stock logic, ?color= handling
- [x] 021 | tests/unit/variant-select.test.js | tests for 020
- [x] 022 | src/components/lightbox.js + css | one lightbox with zoom, arrows, swipe, keyboard, focus trap
- [x] 023 | src/components/buy-box.js + css | price, colors, sizes, quantity, Add to Cart, Buy Now, wishlist, inline missing-choice message
- [x] 024 | src/components/size-guide.js | size guide modal
- [x] 025 | src/components/faq-accordion.js + css | accessible accordion
- [x] 026 | src/components/reviews-section.js + css | read-only list + rating summary
- [x] 027 | src/pages/product.js + product.html | wire gallery, buy box, details, shipping/returns text, related, not-found state
- [x] 028 | src/styles/pages/product.css | product layout

## Batch 4 (Articles and 404)
- [x] 029 | src/components/share-links.js | Web Share API with copy-link fallback
- [x] 030 | src/pages/articles.js + articles.html + src/styles/pages/articles.css | editorial index, category filter, load more
- [x] 031 | src/pages/article.js + article.html | cover, body (sanitized Markdown), "Shop this story", related, 404 for unpublished
- [x] 032 | src/pages/not-found.js + 404.html | friendly 404 with search box and category links
- [x] 033 | src/styles/main.css (edit) | import the new component and page CSS in the right layers

## Final
- [x] 034 | ARCHITECTURE.md, CONTRACTS.md, DECISIONS_LOG.md, PROGRESS.md | update for all Phase 3 files
- [x] 035 | src/styles/main.css (edit) | (added) import hero, editorial-feed, announcement-bar and home CSS now so the home page is styled; 033 still adds the rest later
- [x] 036 | src/pages/lib/scoped-listing-page.js | (added) shared start-up for category.js and collection.js: slug lookup, breadcrumbs, heading, not-found/error states
- [x] 037 | src/pages/lib/product-gallery.js | (added) gallery: thumbnails, arrows, swipe, opens the lightbox; used by 027
- [x] 038 | src/components/article-card.js | (added) article card used by articles.js (owner-reported, not re-checked)
- [x] 039 | src/styles/pages/not-found.css | (added) 404 page styles
