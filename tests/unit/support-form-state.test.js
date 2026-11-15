import { describe, it, expect } from 'vitest';
import { validateSupportForm, validateReply } from '../../src/pages/lib/support-form-state.js';

const GOOD = { name: ' Asha ', email: 'asha@example.com', phone: '', type: 'order_inquiry', order_number: 'sf-100031', message: 'Where is my parcel please?' };

describe('validateSupportForm', () => {
  it('accepts a good form and cleans it', () => {
    const r = validateSupportForm(GOOD);
    expect(r.ok).toBe(true);
    expect(r.clean.name).toBe('Asha');
    expect(r.clean.order_number).toBe('SF-100031');
  });
  it('needs name, email, type and message', () => {
    const r = validateSupportForm({});
    expect(r.ok).toBe(false);
    expect(Object.keys(r.errors)).toEqual(['name', 'email', 'type', 'message']);
  });
  it('checks the email', () => {
    expect(validateSupportForm({ ...GOOD, email: 'nope' }).errors.email).toBeTruthy();
  });
  it('checks the optional phone', () => {
    expect(validateSupportForm({ ...GOOD, phone: '+91 98765 43210' }).clean.phone).toBe('9876543210');
    expect(validateSupportForm({ ...GOOD, phone: '12345' }).errors.phone).toBeTruthy();
  });
  it('checks the message length', () => {
    expect(validateSupportForm({ ...GOOD, message: 'short' }).errors.message).toBeTruthy();
    expect(validateSupportForm({ ...GOOD, message: 'x'.repeat(2001) }).errors.message).toBeTruthy();
  });
  it('checks the order number and the attachment', () => {
    expect(validateSupportForm({ ...GOOD, order_number: 'a b!' }).errors.order_number).toBeTruthy();
    expect(validateSupportForm({ ...GOOD, attachment: { type: 'text/html', size: 10 } }).errors.attachment).toBeTruthy();
    expect(validateSupportForm({ ...GOOD, attachment: { type: 'application/pdf', size: 10 } }).ok).toBe(true);
  });
});

describe('validateReply', () => {
  it('needs text and a limit', () => {
    expect(validateReply('  ').ok).toBe(false);
    expect(validateReply('x'.repeat(2001)).ok).toBe(false);
    expect(validateReply(' thanks ').clean).toBe('thanks');
  });
});
