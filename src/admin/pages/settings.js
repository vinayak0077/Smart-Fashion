// @path: src/admin/pages/settings.js
/**
 * Settings (PLAN_P8_settings 011): store details, seller and invoice details, Cash on Delivery confirmation, order rules,
 * shipping/returns text and search defaults, plus read-only facts and an Integrations guide.
 * Everything goes through adminSettingsService; the database checks settings.manage again, allows only the listed keys
 * and keeps the audit trail. Each section saves on its own. A change made by someone else is never overwritten: you are
 * told, and can reload. Secrets are never shown or stored here: Integrations only names where each secret goes.
 */
import { toast } from '../../components/toast.js';
import { h } from '../../core/dom.js';
import { userMessage } from '../../core/errors.js';
import { adminSettingsService } from '../../services/admin-settings-service.js';
import { createSettingsForm } from '../components/settings-form.js';
import { isVersionConflict } from '../lib/edit-conflict.js';
import { INTEGRATIONS } from '../lib/integration-guide.js';
import { READ_ONLY_FACTS, SETTINGS_SECTIONS } from '../lib/settings-model.js';
import { initAdminPage } from '../guard.js';
import { mountAdminLayout } from '../layout.js';
import '../../styles/components/basics.css';
import '../../styles/admin/orders.css';
import '../../styles/admin/settings.css';

/** "Run `supabase secrets set X`" -> text with <code> pieces (no HTML is ever built from text). */
function inline(text) {
  return String(text || '')
    .split('`')
    .map((part, i) => (i % 2 === 1 ? h('code', {}, part) : part));
}

async function main() {
  const ctx = await initAdminPage();
  if (!ctx) return;
  const layout = mountAdminLayout({ ctx, title: 'Settings' });

  let stored = {};
  const status = h('p', { class: 'a-orders__status', role: 'status' });
  const hosts = {};

  function renderSection(section) {
    const form = createSettingsForm({ section, stored });
    const message = h('p', { class: 'a-orders__message', role: 'alert' });
    message.hidden = true;
    const save = h('button', { type: 'button', class: 'c-button c-button--primary' }, 'Save this section');
    const reload = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Reload settings');
    reload.hidden = true;

    save.addEventListener('click', async () => {
      message.hidden = true;
      reload.hidden = true;
      save.disabled = true;
      try {
        const result = await adminSettingsService.saveSection({ sectionId: section.id, form: form.getForm(), stored });
        if (result.nothingToSave) {
          message.textContent = 'Nothing has changed in this section, so nothing was saved.';
          message.hidden = false;
        } else {
          toast.success(result.changed === 1 ? 'Setting saved.' : `${result.changed} settings saved.`);
          stored = (await adminSettingsService.load()).stored;
          renderSection(section);
          return;
        }
      } catch (error) {
        const matched = form.setErrors(error?.details?.errors);
        if (isVersionConflict(error)) {
          message.textContent = 'These settings were changed by someone else while you were editing. Press Reload settings to see their version, then make your change again.';
          reload.hidden = false;
        } else {
          message.textContent = matched ? 'Please fix the fields marked in the form.' : userMessage(error);
        }
        message.hidden = false;
      }
      save.disabled = false;
    });

    reload.addEventListener('click', async () => {
      reload.disabled = true;
      try {
        stored = (await adminSettingsService.load()).stored;
        SETTINGS_SECTIONS.forEach(renderSection);
        toast.success('Settings reloaded.');
      } catch (error) {
        toast.fromError(error);
        reload.disabled = false;
      }
    });

    hosts[section.id].replaceChildren(
      h('h2', { class: 'a-orders__subheading' }, section.title),
      h('p', { class: 'a-orders__hint' }, section.intro),
      message,
      form.el,
      h('div', { class: 'a-orders__toolbar' }, [save, reload]),
    );
  }

  function renderFacts() {
    return h('section', { class: 'a-orders__block' }, [
      h('h2', { class: 'a-orders__subheading' }, 'Fixed in version 1'),
      h('p', { class: 'a-orders__hint' }, 'These are not switches. They are shown so you know where each thing is decided.'),
      h(
        'ul',
        { class: 'a-settings__facts' },
        READ_ONLY_FACTS.map((fact) =>
          h('li', { class: 'a-settings__fact' }, [
            h('span', {}, fact.label),
            h('span', { class: 'a-settings__fact-value' }, fact.value),
            h('span', { class: 'a-settings__hint' }, fact.why),
          ]),
        ),
      ),
    ]);
  }

  function renderIntegrations() {
    return h('section', { class: 'a-orders__block' }, [
      h('h2', { class: 'a-orders__subheading' }, 'Integrations'),
      h('p', { class: 'a-settings__note' }, 'This page cannot see your secret keys and never stores them. It only tells you where each one goes and how to check that it works. Never paste a secret into chat, a file in the project, or this site.'),
      h(
        'div',
        { class: 'a-settings__integrations' },
        INTEGRATIONS.map((item) =>
          h('details', { class: 'a-settings__integration' }, [
            h('summary', {}, item.name),
            h('div', { class: 'a-settings__integration-body' }, [
              h('p', {}, item.purpose),
              item.publicNames.length ? h('p', {}, ['Public names (safe in the browser): ', ...item.publicNames.map((n, i) => [i ? ', ' : '', h('code', {}, n)]).flat()]) : null,
              item.secretNames.length ? h('p', {}, 'Secret names (server only):') : null,
              item.secretNames.length ? h('ul', { class: 'a-settings__names' }, item.secretNames.map((n) => h('li', {}, n))) : null,
              h('p', {}, ['Where to set it: ', ...inline(item.whereToSet)]),
              h('p', {}, `How to check: ${item.howToCheck}`),
            ]),
          ]),
        ),
      ),
    ]);
  }

  for (const section of SETTINGS_SECTIONS) hosts[section.id] = h('section', { class: 'a-orders__block' });

  layout.content.append(
    h('p', { class: 'a-orders__lead' }, 'Business details and rules for the store. Each section saves on its own. Every change is written to the activity log (private values are never shown there).'),
    status,
    ...SETTINGS_SECTIONS.map((s) => hosts[s.id]),
    renderFacts(),
    renderIntegrations(),
  );

  try {
    stored = (await adminSettingsService.load()).stored;
    SETTINGS_SECTIONS.forEach(renderSection);
  } catch (error) {
    status.textContent = `${userMessage(error)} Reload the page to try again.`;
  }
}

main();

// END OF FILE
