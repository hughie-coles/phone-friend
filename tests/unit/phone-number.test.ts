import { describe, it, expect } from 'vitest';
import { validatePhoneNumber, isE164PlusOne } from '../../src/shared/validation/phone-number.js';

describe('validatePhoneNumber', () => {
  it('accepts valid +1 E.164 number', () => {
    expect(validatePhoneNumber('+14165551234')).toEqual({ valid: true });
  });

  it('rejects number without +1 prefix', () => {
    expect(validatePhoneNumber('+447911123456')).toEqual({
      valid: false,
      error: 'Only +1 (North American) numbers are supported',
    });
  });

  it('rejects number without leading +', () => {
    expect(validatePhoneNumber('14165551234')).toEqual({
      valid: false,
      error: 'Phone number must be in E.164 format (e.g. +14165551234)',
    });
  });

  it('rejects number that is too short', () => {
    expect(validatePhoneNumber('+1416555')).toEqual({
      valid: false,
      error: 'Phone number must be in E.164 format (e.g. +14165551234)',
    });
  });

  it('rejects empty string', () => {
    expect(validatePhoneNumber('')).toEqual({
      valid: false,
      error: 'Phone number must be in E.164 format (e.g. +14165551234)',
    });
  });

  it('rejects number with non-digit characters after +', () => {
    expect(validatePhoneNumber('+1416555abcd')).toEqual({
      valid: false,
      error: 'Phone number must be in E.164 format (e.g. +14165551234)',
    });
  });
});

describe('isE164PlusOne', () => {
  it('returns true for valid +1 number', () => {
    expect(isE164PlusOne('+14165551234')).toBe(true);
  });

  it('returns false for invalid number', () => {
    expect(isE164PlusOne('not-a-number')).toBe(false);
  });
});
