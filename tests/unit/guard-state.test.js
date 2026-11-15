// @path: tests/unit/guard-state.test.js
import { describe, expect, it } from 'vitest';
import { decideAccess, deniedMessage, targetFor } from '../../src/admin/lib/guard-state.js';

const aal1 = { userId: 'u1', aal: 'aal1' };
const aal2 = { userId: 'u1', aal: 'aal2' };
const staff = { isStaff: true, permissions: ['orders.view'] };

describe('guard-state', () => {
  it('no session means sign in', () => {
    expect(decideAccess({ session: null })).toEqual({ action: 'sign_in' });
    expect(decideAccess()).toEqual({ action: 'sign_in' });
  });

  it('without a second factor: enrol first, even if the person claims to be staff', () => {
    expect(decideAccess({ session: aal1, verifiedFactors: 0, who: staff }).action).toBe('enrol_mfa');
  });

  it('with a verified factor but not yet verified this session: verify', () => {
    expect(decideAccess({ session: aal1, verifiedFactors: 1 }).action).toBe('verify_mfa');
  });

  it('a verified session that is not staff is denied', () => {
    expect(decideAccess({ session: aal2, who: { isStaff: false } })).toEqual({ action: 'denied', reason: 'not_staff' });
    expect(decideAccess({ session: aal2, who: null }).reason).toBe('not_staff');
  });

  it('staff without the page permission is denied; with it is allowed', () => {
    expect(decideAccess({ session: aal2, who: staff, permission: ['returns.view'] })).toEqual({ action: 'denied', reason: 'missing_permission' });
    expect(decideAccess({ session: aal2, who: staff, permission: ['returns.view', 'orders.view'] })).toEqual({ action: 'allow' });
    expect(decideAccess({ session: aal2, who: staff, permission: null })).toEqual({ action: 'allow' });
  });

  it('the staff flag must be exactly true', () => {
    expect(decideAccess({ session: aal2, who: { isStaff: 'yes', permissions: [] } }).action).toBe('denied');
  });

  it('builds the redirect targets and keeps next encoded', () => {
    expect(targetFor({ action: 'sign_in' }, '/admin/orders.html?page=2')).toBe('/admin/login.html?next=%2Fadmin%2Forders.html%3Fpage%3D2');
    expect(targetFor({ action: 'verify_mfa' }, '/admin/orders.html')).toBe('/admin/login.html?step=mfa&next=%2Fadmin%2Forders.html');
    expect(targetFor({ action: 'verify_mfa' })).toBe('/admin/login.html?step=mfa');
    expect(targetFor({ action: 'enrol_mfa' })).toBe('/admin/security.html');
    expect(targetFor({ action: 'denied', reason: 'missing_permission' })).toBe('/admin/access-denied.html?reason=missing_permission');
    expect(targetFor({ action: 'denied', reason: 'weird' })).toBe('/admin/access-denied.html?reason=not_staff');
    expect(targetFor({ action: 'allow' })).toBeNull();
  });

  it('denied messages never name a permission', () => {
    expect(/[a-z_]+\.[a-z_]+/.test(deniedMessage('missing_permission'))).toBe(false);
    expect(deniedMessage('not_staff')).toMatch(/not set up as staff/);
    expect(deniedMessage('anything')).toMatch(/not set up as staff/);
  });
});

// END OF FILE
