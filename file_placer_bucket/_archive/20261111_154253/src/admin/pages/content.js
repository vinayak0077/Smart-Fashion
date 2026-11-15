// @path: src/admin/pages/content.js
/**
 * Home page content (PLAN_P8_content 020): three tabs: Homepage sections, Banners, Announcement bars.
 * Each tab lists its items with the order (Up / Down), the state (sections and banners: Publish / Unpublish / Archive;
 * announcement bars: switch on / off), and an Edit drawer. All writes go through adminContentService; the database checks
 * content.manage, the version and writes the audit entry. The browser only helps and explains.
 */
import { toast } from '../../components/toast.js';
import { h } from '../../core/dom.js';
import { userMessage } from '../../core/errors.js';
import { getRepos } from '../../repositories/registry.js';
import { adminContentService } from '../../services/admin-content-service.js';
import { createAdminDrawer } from '../components/drawer.js';
import { createSectionForm } from '../components/section-form.js';
import { createAnnouncementForm } from '../components/announcement-form.js';
import { allowedMoves, contentState, contentStateLabel, MOVE_LABELS } from '../lib/content-model.js';
import { formFromSection, isDrawnByShop, moveInOrder, sectionTypeLabel, windowWords } from '../lib/section-model.js';
import { initAdminPage } from '../guard.js';
import { mountAdminLayout } from '../layout.js';
import '../../styles/components/basics.css';
import '../../styles/admin/orders.css';
import '../../styles/admin/content.css';

const PAGE_SIZE = 100;

function uploadImage(folder, file) {
  return getRepos().storage.uploadAdminContentImage(folder, file);
}

function badge(text, tone) {
  return h('span', { class: `a-orders__badge a-orders__badge--${tone}` }, text);
}

function button(text, kind, onClick) {
  const b = h('button', { type: 'button', class: `c-button c-button--${kind}` }, text);
  b.addEventListener('click', onClick);
  return b;
}

/** The three tabs share one panel builder. */
function createPanel({ kind, noun, lead, newLabel, describe, stateMode, openEditor }) {
  const root = h('section', { class: 'a-content-panel' });
  const status = h('p', { class: 'a-orders__status', role: 'status' });
  const list = h('div', { class: 'a-content-list' });
  let rows = [];

  async function reload() {
    status.textContent = 'Loading...';
    try {
      const data = await adminContentService.list(kind, { page: 1, pageSize: PAGE_SIZE, sort: { field: 'sort_order', direction: 'asc' } });
      rows = data.rows || [];
      status.textContent = rows.length === 0 ? `No ${noun}s yet.` : '';
      render();
    } catch (error) {
      status.textContent = `${userMessage(error)} Reload the page to try again.`;
    }
  }

  async function act(task, doneText) {
    try {
      await task();
      toast.success(doneText);
    } catch (error) {
      toast.fromError(error);
    }
    await reload();
  }

  function moveRow(row, direction) {
    const ids = rows.map((r) => r.id);
    const next = moveInOrder(ids, row.id, direction);
    if (next.join() === ids.join()) return;
    return act(() => adminContentService.reorder({ kind, ids: next }), 'The order was saved.');
  }

  function render() {
    list.replaceChildren();
    rows.forEach((row, index) => {
      const info = describe(row);
      const actions = [];
      const up = button('Up', 'secondary', () => moveRow(row, -1));
      up.disabled = index === 0;
      up.setAttribute('aria-label', `Move ${info.name} up`);
      const down = button('Down', 'secondary', () => moveRow(row, 1));
      down.disabled = index === rows.length - 1;
      down.setAttribute('aria-label', `Move ${info.name} down`);
      actions.push(up, down);
      if (stateMode === 'active') {
        const on = row.is_active !== false;
        actions.push(button(on ? 'Switch off' : 'Switch on', 'secondary', () => act(() => adminContentService.setActive({ id: row.id, active: !on, expectedVersion: row.version }), on ? 'The bar was switched off.' : 'The bar was switched on.')));
      } else {
        for (const to of allowedMoves(row.status)) {
          actions.push(button(MOVE_LABELS[to], to === 'published' ? 'primary' : 'secondary', () => act(() => adminContentService.setState({ kind, id: row.id, to, expectedVersion: row.version }), 'The state was changed.')));
        }
      }
      actions.push(button('Edit', 'secondary', () => openEditor(row, reload)));
      list.append(h('article', { class: 'a-content-item' }, [
        h('div', { class: 'a-content-item__main' }, [
          h('strong', {}, info.name),
          info.detail ? h('p', { class: 'a-orders__hint' }, info.detail) : null,
          badge(info.state, info.tone),
        ]),
        h('div', { class: 'a-content-item__actions' }, actions),
      ]));
    });
  }

  root.append(
    h('p', { class: 'a-orders__lead' }, lead),
    h('div', { class: 'a-orders__toolbar' }, [button(newLabel, 'primary', () => openEditor(null, reload))]),
    status,
    list,
  );
  return { el: root, reload };
}

async function main() {
  const ctx = await initAdminPage();
  if (!ctx) return;
  const layout = mountAdminLayout({ ctx, title: 'Home page content' });

  let drawer = null;
  function ensureDrawer() {
    if (!drawer) drawer = createAdminDrawer({ title: 'Edit' });
    if (!drawer.el.isConnected) document.body.append(drawer.el);
    return drawer;
  }

  /** Opens the drawer for one editor. save(form) writes; stateButtons are optional. */
  function openDrawer({ title, form, save, noun }) {
    const notice = h('p', { class: 'a-orders__status', role: 'status' });
    const buttons = [];
    const busy = (v) => buttons.forEach((b) => { b.disabled = v; });
    const saveBtn = button('Save', 'primary', async () => {
      busy(true);
      notice.textContent = '';
      form.setErrors({});
      try {
        await save(form.getForm());
        toast.success(`The ${noun} was saved.`);
        drawer.close();
        await save.reload();
      } catch (error) {
        const errors = error?.details?.errors;
        if (errors && Object.keys(errors).length) form.setErrors(errors);
        notice.textContent = error?.code === 'CONFLICT_VERSION' ? `Someone else changed this ${noun}. Close this panel, reload the page and try again.` : userMessage(error);
        toast.fromError(error);
        busy(false);
      }
    });
    const closeBtn = button('Close', 'secondary', () => drawer.close());
    buttons.push(saveBtn);
    const d = ensureDrawer();
    d.setTitle(title);
    d.setBody(h('div', { class: 'a-content-drawer' }, [form.el, notice]));
    d.setActions([saveBtn, closeBtn]);
    d.open();
    form.focusFirst();
  }

  async function loadOne(kind, row) {
    if (!row) return null;
    const data = await adminContentService.get(kind, row.id);
    return data?.item || data || row;
  }

  const sections = createPanel({
    kind: 'section',
    noun: 'section',
    lead: 'The blocks on the home page, top to bottom. Use Up and Down to change the order. Only published sections show on the shop.',
    newLabel: 'New section',
    stateMode: 'state',
    describe: (row) => {
      const state = contentState(row);
      const heading = row.config && typeof row.config.heading === 'string' ? row.config.heading : '';
      return {
        name: sectionTypeLabel(row.type),
        detail: [heading, isDrawnByShop(row.type) ? '' : 'The shop does not draw this type.'].filter(Boolean).join(' · '),
        state: contentStateLabel(state),
        tone: state === 'published' ? 'good' : state === 'draft' ? 'warn' : 'neutral',
      };
    },
    openEditor: async (row, reload) => {
      let item = null;
      try {
        item = await loadOne('section', row);
      } catch (error) {
        toast.fromError(error);
        return;
      }
      const existingConfig = item?.config || null;
      let version = item?.version ?? null;
      let id = item?.id ?? null;
      const form = createSectionForm({ kind: 'section', initial: item ? formFromSection(item) : {}, uploadImage });
      const save = async (values) => {
        const r = await adminContentService.saveSection({ id, form: values, existingConfig, expectedVersion: version });
        id = r.id ?? id;
        version = r.version ?? version;
      };
      save.reload = reload;
      openDrawer({ title: item ? 'Edit section' : 'New section', form, save, noun: 'section' });
    },
  });

  const banners = createPanel({
    kind: 'banner',
    noun: 'banner',
    lead: 'Promotional banners. Saving keeps the state; press Publish to show a banner on the shop.',
    newLabel: 'New banner',
    stateMode: 'state',
    describe: (row) => {
      const state = contentState(row);
      return {
        name: row.title || row.placement || 'Banner',
        detail: row.placement ? `Shows at: ${row.placement}` : '',
        state: contentStateLabel(state),
        tone: state === 'published' ? 'good' : state === 'draft' ? 'warn' : 'neutral',
      };
    },
    openEditor: async (row, reload) => {
      let item = null;
      try {
        item = await loadOne('banner', row);
      } catch (error) {
        toast.fromError(error);
        return;
      }
      let version = item?.version ?? null;
      let id = item?.id ?? null;
      const form = createSectionForm({ kind: 'banner', initial: item || {}, uploadImage });
      const save = async (values) => {
        const r = await adminContentService.saveBanner({ id, form: values, expectedVersion: version });
        id = r.id ?? id;
        version = r.version ?? version;
      };
      save.reload = reload;
      openDrawer({ title: item ? 'Edit banner' : 'New banner', form, save, noun: 'banner' });
    },
  });

  const bars = createPanel({
    kind: 'announcement',
    noun: 'bar',
    lead: 'The thin message line at the top of the shop. A bar shows only while it is switched on and inside its start and end times.',
    newLabel: 'New bar',
    stateMode: 'active',
    describe: (row) => {
      const words = windowWords(row);
      return { name: row.message || 'Bar', detail: row.link_url || '', state: words, tone: words === 'On now' ? 'good' : words === 'Ended' || words === 'Switched off' ? 'neutral' : 'warn' };
    },
    openEditor: async (row, reload) => {
      let item = null;
      try {
        item = await loadOne('announcement', row);
      } catch (error) {
        toast.fromError(error);
        return;
      }
      let version = item?.version ?? null;
      let id = item?.id ?? null;
      const form = createAnnouncementForm({ initial: item || {} });
      const save = async (values) => {
        const r = await adminContentService.saveBar({ id, form: values, expectedVersion: version });
        id = r.id ?? id;
        version = r.version ?? version;
      };
      save.reload = reload;
      openDrawer({ title: item ? 'Edit bar' : 'New bar', form, save, noun: 'bar' });
    },
  });

  const tabs = [
    { key: 'sections', label: 'Homepage sections', panel: sections },
    { key: 'banners', label: 'Banners', panel: banners },
    { key: 'bars', label: 'Announcement bars', panel: bars },
  ];
  const loaded = new Set();
  const tabList = h('div', { class: 'a-content-tabs', role: 'tablist', 'aria-label': 'Home page content' });
  const buttonsByKey = {};

  async function select(key) {
    for (const t of tabs) {
      const on = t.key === key;
      buttonsByKey[t.key].setAttribute('aria-selected', on ? 'true' : 'false');
      buttonsByKey[t.key].tabIndex = on ? 0 : -1;
      t.panel.el.hidden = !on;
    }
    const tab = tabs.find((t) => t.key === key);
    if (!loaded.has(key)) {
      loaded.add(key);
      await tab.panel.reload();
    }
  }

  tabs.forEach((t, i) => {
    const b = h('button', { type: 'button', class: 'a-content-tabs__tab', role: 'tab', id: `content-tab-${t.key}` }, t.label);
    b.addEventListener('click', () => select(t.key));
    b.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
      buttonsByKey[next.key].focus();
      select(next.key);
    });
    buttonsByKey[t.key] = b;
    tabList.append(b);
    t.panel.el.setAttribute('role', 'tabpanel');
    t.panel.el.setAttribute('aria-labelledby', `content-tab-${t.key}`);
  });

  layout.content.append(tabList, ...tabs.map((t) => t.panel.el));
  await select('sections');
}

main();

// END OF FILE
