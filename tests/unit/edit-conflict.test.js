// @path: tests/unit/edit-conflict.test.js
import { describe, expect, it } from 'vitest';
import { afterError, afterSave, buildUpdatePayload, isVersionConflict, reloadAfterConflict, startEdit } from '../../src/admin/lib/edit-conflict.js';

describe('edit-conflict', () => {
  it('needs an id and an integer version to start', () => {
    expect(() => startEdit({ id: 'p1' })).toThrow();
    expect(() => startEdit(null)).toThrow();
    expect(startEdit({ id: 'p1', version: 3 })).toMatchObject({ id: 'p1', version: 3, status: 'editing' });
  });

  it('always sends the loaded version, even if the form tries to set another', () => {
    const edit = startEdit({ id: 'p1', version: 3 });
    expect(buildUpdatePayload(edit, { title: 'Shirt', version: 99, id: 'other' })).toEqual({ id: 'p1', version: 3, title: 'Shirt' });
  });

  it('recognises the conflict code in both error shapes', () => {
    expect(isVersionConflict({ code: 'CONFLICT_VERSION' })).toBe(true);
    expect(isVersionConflict({ error: { code: 'CONFLICT_VERSION' } })).toBe(true);
    expect(isVersionConflict({ code: 'FORBIDDEN' })).toBe(false);
    expect(isVersionConflict(null)).toBe(false);
  });

  it('a conflict becomes a prompt and keeps the old version', () => {
    const edit = startEdit({ id: 'p1', version: 3 });
    const next = afterError(edit, { code: 'CONFLICT_VERSION' });
    expect(next.status).toBe('conflict');
    expect(next.version).toBe(3);
    expect(next.message).toMatch(/someone else/);
  });

  it('another error stays an error with its own message', () => {
    const next = afterError(startEdit({ id: 'p1', version: 3 }), { code: 'NETWORK', message: 'Offline' });
    expect(next).toMatchObject({ status: 'error', message: 'Offline', version: 3 });
  });

  it('a save moves to the returned version, or version + 1', () => {
    const edit = startEdit({ id: 'p1', version: 3 });
    expect(afterSave(edit, { version: 7 }).version).toBe(7);
    expect(afterSave(edit, {}).version).toBe(4);
    expect(afterSave(afterError(edit, { code: 'CONFLICT_VERSION' }), { version: 5 }).status).toBe('editing');
  });

  it('reload adopts the latest row', () => {
    expect(reloadAfterConflict({ id: 'p1', version: 9 })).toMatchObject({ version: 9, status: 'editing' });
  });
});

// END OF FILE
