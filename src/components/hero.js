/**
 * Hero (PART 5.1 additions, D27): art-directed <picture>, scrim, fetchpriority="high",
 * heading "Fashion as a Class" (editable in admin), at most one call to action.
 *
 * Config comes from a homepage_sections row of type 'hero':
 *   { heading, subheading?, cta_label?, cta_url?, images?: { desktop, tablet, mobile }, image_alt? }
 * Images default to /brand/hero-<crop>.jpg (see scripts/check-assets.mjs). The production build fails if they
 * are missing; in development a neutral placeholder is shown only when the photographs fail to load, so nothing looks broken
 * while you wait for them.
 *
 * The root element carries data-hero so the navbar can watch it (transparent over the hero, solid after).
 * Only plain DOM calls and textContent are used: admin text is never inserted as HTML.
 */

export const DEFAULT_HEADING = 'Fashion as a Class';

const CROPS = Object.freeze({
  desktop: { media: '(min-width: 1024px)', width: 1920, height: 1080 },
  tablet: { media: '(min-width: 768px)', width: 1200, height: 1400 },
  mobile: { media: null, width: 800, height: 1200 },
});

export function defaultHeroImages() {
  return {
    desktop: '/brand/hero-desktop.jpg',
    tablet: '/brand/hero-tablet.jpg',
    mobile: '/brand/hero-mobile.jpg',
  };
}

/** Only same-site paths ("/shop") and https links are allowed for the button. */
export function safeHeroLink(url) {
  if (typeof url !== 'string') return null;
  const value = url.trim();
  if (/^\/(?!\/)[^\s]*$/.test(value)) return value;
  if (/^https:\/\/[^\s]+$/i.test(value)) return value;
  return null;
}

function isDevelopment() {
  try {
    return Boolean(import.meta.env && import.meta.env.DEV);
  } catch {
    return false;
  }
}

function pickImages(config) {
  const given = config && typeof config.images === 'object' && config.images ? config.images : {};
  const fallback = defaultHeroImages();
  const out = {};
  for (const crop of Object.keys(CROPS)) {
    out[crop] = typeof given[crop] === 'string' && given[crop] ? given[crop] : fallback[crop];
  }
  return out;
}

/**
 * Tells the browser to fetch the right crop early (LCP). Safe to call more than once.
 * @param {{ desktop: string, tablet: string, mobile: string }} images
 */
export function preloadHeroImages(images = defaultHeroImages()) {
  if (typeof document === 'undefined') return;
  const wide = '(min-width: 1024px)';
  const mid = '(min-width: 768px) and (max-width: 1023.98px)';
  const small = '(max-width: 767.98px)';
  const entries = [
    ['desktop', wide],
    ['tablet', mid],
    ['mobile', small],
  ];
  for (const [crop, media] of entries) {
    const href = images[crop];
    if (!href || document.head.querySelector(`link[rel="preload"][data-hero-preload="${crop}"]`)) continue;
    const link = document.createElement('link');
    link.rel = 'preload';
    link.as = 'image';
    link.href = href;
    link.media = media;
    link.setAttribute('fetchpriority', 'high');
    link.dataset.heroPreload = crop;
    document.head.appendChild(link);
  }
}

function buildPicture(images, alt) {
  const picture = document.createElement('picture');
  picture.className = 'c-hero__picture';
  for (const crop of ['desktop', 'tablet']) {
    const source = document.createElement('source');
    source.media = CROPS[crop].media;
    source.srcset = images[crop];
    picture.appendChild(source);
  }
  const img = document.createElement('img');
  img.className = 'c-hero__image';
  img.src = images.mobile;
  img.alt = alt;
  img.width = CROPS.mobile.width;
  img.height = CROPS.mobile.height;
  img.decoding = 'async';
  img.loading = 'eager';
  img.setAttribute('fetchpriority', 'high');
  picture.appendChild(img);
  return picture;
}

/**
 * @param {{ heading?: string, subheading?: string, cta_label?: string, cta_url?: string,
 *           images?: object, image_alt?: string }} [config]
 * @returns {HTMLElement}
 */
export function renderHero(config = {}) {
  const heading = typeof config.heading === 'string' && config.heading.trim() ? config.heading.trim() : DEFAULT_HEADING;
  const sub = typeof config.subheading === 'string' ? config.subheading.trim() : '';
  const ctaLabel = typeof config.cta_label === 'string' ? config.cta_label.trim() : '';
  const ctaUrl = safeHeroLink(config.cta_url);
  const alt = typeof config.image_alt === 'string' ? config.image_alt.trim() : '';
  const images = pickImages(config);

  const root = document.createElement('section');
  root.className = 'c-hero';
  root.dataset.hero = 'true';
  root.setAttribute('aria-label', heading);

  const media = document.createElement('div');
  media.className = 'c-hero__media';
  media.appendChild(buildPicture(images, alt));
  preloadHeroImages(images);
  if (isDevelopment() && !config.images) {
    // Development only: if the default photographs cannot be loaded (not yet in public/brand/), show a plain
    // placeholder instead of a broken image. When the photographs exist, they are shown.
    const img = media.querySelector('img');
    img.addEventListener(
      'error',
      () => {
        root.classList.add('c-hero--placeholder');
        const note = document.createElement('p');
        note.className = 'c-hero__placeholder-note';
        note.textContent = 'Development placeholder: add hero-desktop, hero-tablet and hero-mobile images to public/brand/.';
        media.replaceChildren(note);
      },
      { once: true },
    );
  }
  root.appendChild(media);

  const scrim = document.createElement('div');
  scrim.className = 'c-hero__scrim';
  scrim.setAttribute('aria-hidden', 'true');
  root.appendChild(scrim);

  const content = document.createElement('div');
  content.className = 'c-hero__content';

  const title = document.createElement('h1');
  title.className = 'c-hero__title';
  title.textContent = heading;
  content.appendChild(title);

  if (sub) {
    const p = document.createElement('p');
    p.className = 'c-hero__sub';
    p.textContent = sub;
    content.appendChild(p);
  }

  if (ctaLabel && ctaUrl) {
    const a = document.createElement('a');
    a.className = 'c-hero__cta';
    a.href = ctaUrl;
    a.textContent = ctaLabel;
    if (/^https:/i.test(ctaUrl)) a.rel = 'noopener noreferrer';
    content.appendChild(a);
  }

  root.appendChild(content);
  return root;
}

// END OF FILE
