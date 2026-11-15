// @path: src/services/admin-settings-service.js
/**
 * adminSettingsService (PLAN_P8_settings 007): store settings for the admin (permission settings.manage, checked by the
 * database). Pages call only this service. The database repeats every rule and allows only the listed keys.
 *   load()                                  -> { stored }   stored = { key: { value, version, scope } }
 *   saveSection({ sectionId, form, stored }) -> { saved, changed, nothingToSave }
 *       form = { key: text } for the boxes of that section; stored = what load() returned (its versions are sent back
 *       so a change made by someone else is refused, never overwritten).
 * Validation failures throw VALIDATION_FAILED with details.errors = { key: message }.
 */
import { AppError } from '../core/errors.js';
import { getRepos } from '../repositories/registry.js';
import { buildSectionChanges, getSection } from '../admin/lib/settings-model.js';

function fail(errors, message) {
  const first = message || Object.values(errors || {})[0] || 'Please check the form.';
  throw new AppError('VALIDATION_FAILED', first, { errors: errors || {} });
}

export const adminSettingsService = {
  async load() {
    const { items } = await getRepos().auth.getAdminSettings();
    const stored = {};
    for (const it of items) stored[it.key] = { value: it.value, version: it.version, scope: it.scope };
    return { stored };
  },

  async saveSection({ sectionId, form, stored } = {}) {
    const section = getSection(sectionId);
    if (!section) fail({}, 'Choose a settings section first.');
    const { changes, errors } = buildSectionChanges(section, stored || {}, form || {});
    if (Object.keys(errors).length > 0) fail(errors);
    if (changes.length === 0) return { saved: [], changed: 0, nothingToSave: true };
    const payload = changes.map((c) => ({ key: c.key, value: c.value, expected_version: c.expected_version }));
    const { saved } = await getRepos().auth.saveAdminSettings(payload);
    return { saved, changed: saved.filter((s) => s.changed).length, nothingToSave: false };
  },
};

// END OF FILE
