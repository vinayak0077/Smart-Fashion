import { describe, it, expect } from 'vitest';
import {
  isEmail,
  isIndianPhone,
  normalizeIndianPhone,
  isPin,
  passwordStrength,
  validateFields,
  rules,
  isBlank,
} from '../../src/core/validate.js';

describe('validate', () => {
  it('checks emails', () => {
    for (const ok of ['a@b.co', 'first.last+tag@example.com']) expect(isEmail(ok)).toBe(true);
    for (const bad of ['', 'a@b', '@b.com', 'a b@c.com', 'a@b.c', null])
      expect(isEmail(bad)).toBe(false);
    expect(isEmail(`${'a'.repeat(65)}@example.com`)).toBe(false);
  });
  it('normalises Indian mobile numbers', () => {
    for (const ok of [
      '9876543210',
      '98765 43210',
      '+91 98765 43210',
      '919876543210',
      '09876543210',
      '+91-98765-43210',
    ]) {
      expect(normalizeIndianPhone(ok)).toBe('9876543210');
    }
    for (const bad of ['1234567890', '987654321', '98765432100', 'abcdefghij', '', null])
      expect(isIndianPhone(bad)).toBe(false);
  });
  it('checks PIN codes: 6 digits, not starting with 0', () => {
    expect(isPin('141401')).toBe(true);
    expect(isPin(' 110001 ')).toBe(true);
    for (const bad of ['011001', '12345', '1234567', 'abcdef', '', null])
      expect(isPin(bad)).toBe(false);
  });
  it('scores passwords', () => {
    expect(passwordStrength('short1').issues).toContain('too_short');
    expect(passwordStrength('allletters').issues).toContain('needs_number');
    expect(passwordStrength('12345678').issues).toContain('needs_letter');
    expect(passwordStrength('Tr0ubadour9').ok).toBe(true);
    expect(passwordStrength('Password123').issues).toContain('too_common'); // lower-cased match
    expect(passwordStrength('password1').issues).toContain('too_common');
    expect(passwordStrength('a1'.repeat(40)).issues).toContain('too_long');
    expect(passwordStrength('abcd1234').score).toBe(1);
    expect(passwordStrength('Abcdefgh1234!').score).toBe(4);
    expect(passwordStrength('bad').score).toBe(0);
  });
  it('runs field rules and reports the first failure per field', () => {
    const schema = {
      email: [rules.required('Email needed'), rules.email()],
      pin: [rules.pin()],
      note: [rules.maxLength(5)],
    };
    expect(validateFields(schema, { email: '', pin: '', note: '' })).toEqual({
      valid: false,
      errors: { email: 'Email needed' },
    });
    const result = validateFields(schema, { email: 'x', pin: '12', note: 'toolong' });
    expect(result.valid).toBe(false);
    expect(Object.keys(result.errors).sort()).toEqual(['email', 'note', 'pin']);
    expect(validateFields(schema, { email: 'a@b.co', pin: '141401', note: 'ok' }).valid).toBe(true);
    expect(isBlank('  ')).toBe(true);
  });
});
