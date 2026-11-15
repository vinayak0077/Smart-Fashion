import { describe, it, expect } from 'vitest';
import { ACCOUNT_SECTIONS, sectionForPath, loginRedirectUrl } from '../../src/pages/lib/account-nav.js';

describe('ACCOUNT_SECTIONS', () => {
  it('lists the eight sidebar sections in order', () => {
    expect(ACCOUNT_SECTIONS.map((s) => s.key)).toEqual(['overview', 'profile', 'orders', 'addresses', 'wishlist', 'returns', 'support', 'settings']);
  });
});

describe('sectionForPath', () => {
  it('finds the section', () => {
    expect(sectionForPath('/account')).toBe('overview');
    expect(sectionForPath('/account/')).toBe('overview');
    expect(sectionForPath('/account/orders')).toBe('orders');
    expect(sectionForPath('/account/orders/abc-123')).toBe('orders');
    expect(sectionForPath('/account/support?x=1')).toBe('support');
    expect(sectionForPath('/wishlist')).toBe('wishlist');
  });
  it('falls back to overview inside /account and null outside it', () => {
    expect(sectionForPath('/account/unknown')).toBe('overview');
    expect(sectionForPath('/shop')).toBeNull();
    expect(sectionForPath(undefined)).toBeNull();
  });
});

describe('loginRedirectUrl', () => {
  it('keeps the address and the query', () => {
    expect(loginRedirectUrl('/account/orders', '?page=2')).toBe('/login?next=%2Faccount%2Forders%3Fpage%3D2');
  });
  it('never redirects to another site', () => {
    expect(loginRedirectUrl('//evil.example')).toBe('/login?next=%2Faccount');
    expect(loginRedirectUrl('https://evil.example')).toBe('/login?next=%2Faccount');
  });
});
