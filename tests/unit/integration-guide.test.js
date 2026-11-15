// @path: tests/unit/integration-guide.test.js
import { describe, it, expect } from 'vitest';
import { INTEGRATIONS, getIntegration, looksLikeSecretValue } from '../../src/admin/lib/integration-guide.js';

describe('integration guide', () => {
  it('lists each integration once with the needed fields', () => {
    const ids = INTEGRATIONS.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const i of INTEGRATIONS) {
      expect(i.name).toBeTruthy();
      expect(i.purpose).toBeTruthy();
      expect(i.whereToSet).toBeTruthy();
      expect(i.howToCheck).toBeTruthy();
    }
  });
  it('finds an integration by id', () => {
    expect(getIntegration('razorpay').secretNames).toContain('RAZORPAY_KEY_SECRET');
    expect(getIntegration('nope')).toBeNull();
  });
  it('holds names only, never a secret value', () => {
    for (const i of INTEGRATIONS) {
      expect(looksLikeSecretValue(JSON.stringify(i))).toBe(false);
    }
  });
  it('the value detector catches real-looking secrets', () => {
    expect(looksLikeSecretValue('rzp_live_AbCdEf123456')).toBe(true);
    expect(looksLikeSecretValue('RAZORPAY_KEY_SECRET')).toBe(false);
  });
});
// END OF FILE
