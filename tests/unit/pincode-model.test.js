// @path: tests/unit/pincode-model.test.js
import { describe, it, expect } from 'vitest';
import { normalisePin, canonicalState, parseStateList, parseYesNo, parsePinList, summarisePins } from '../../src/admin/lib/pincode-model.js';

describe('single values', () => {
  it('checks a PIN', () => {
    expect(normalisePin('560 001')).toBe('560001');
    expect(normalisePin('060001')).toBeNull();
    expect(normalisePin('12345')).toBeNull();
  });
  it('fixes state spelling', () => {
    expect(canonicalState('tamil nadu')).toBe('Tamil Nadu');
    expect(canonicalState('Jammu & Kashmir')).toBe('Jammu and Kashmir');
    expect(canonicalState('Atlantis')).toBeNull();
  });
  it('reads yes and no', () => {
    expect(parseYesNo('Yes')).toBe(true);
    expect(parseYesNo('0')).toBe(false);
    expect(parseYesNo('maybe')).toBeNull();
  });
});

describe('parseStateList', () => {
  it('reads text, fixes spelling, drops repeats and lists unknown names', () => {
    expect(parseStateList('goa, GOA; Kerala, Mars')).toEqual({ states: ['Goa', 'Kerala'], unknown: ['Mars'] });
    expect(parseStateList(['Assam'])).toEqual({ states: ['Assam'], unknown: [] });
  });
});

describe('parsePinList', () => {
  it('reads several PINs on one line and one per line', () => {
    const r = parsePinList('110001 110002, 110003\n560001');
    expect(r.rows.map((x) => x.pincode)).toEqual(['110001', '110002', '110003', '560001']);
    expect(r.rows[0].cod_available).toBe(true);
  });
  it('reads full rows and skips a header', () => {
    const r = parsePinList('pincode,city,state,cod\n560001, Bengaluru ,karnataka,no');
    expect(r.errors).toHaveLength(0);
    expect(r.rows).toEqual([{ pincode: '560001', city: 'Bengaluru', state: 'Karnataka', cod_available: false }]);
  });
  it('reports bad lines and counts duplicates', () => {
    const r = parsePinList('560001\n560001\nabc\n560002,X,Nowhere\n560003,X,Kerala,maybe');
    expect(r.rows).toHaveLength(1);
    expect(r.duplicates).toBe(1);
    expect(r.errors.map((e) => e.line)).toEqual([3, 4, 5]);
  });
  it('limits the list size', () => {
    const r = parsePinList('110001\n110002\n110003', { maxRows: 2 });
    expect(r.rows).toHaveLength(2);
    expect(r.errors).toHaveLength(1);
  });
  it('never throws on empty input', () => {
    expect(parsePinList(null).rows).toEqual([]);
  });
});

describe('summarisePins', () => {
  it('counts', () => {
    const s = summarisePins([
      { pincode: '1', state: 'Goa', cod_available: true },
      { pincode: '2', state: 'Goa', cod_available: false }
    ]);
    expect(s).toEqual({ count: 2, cod: 1, noCod: 1, states: ['Goa'] });
  });
});
// END OF FILE
