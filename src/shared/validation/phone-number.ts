const E164_REGEX = /^\+[1-9]\d{6,14}$/;
const PLUS_ONE_REGEX = /^\+1\d{10}$/;

export type ValidationResult =
  | { valid: true }
  | { valid: false; error: string };

export function validatePhoneNumber(number: string): ValidationResult {
  if (!E164_REGEX.test(number)) {
    return { valid: false, error: 'Phone number must be in E.164 format (e.g. +14165551234)' };
  }
  if (!number.startsWith('+1')) {
    return { valid: false, error: 'Only +1 (North American) numbers are supported' };
  }
  if (!PLUS_ONE_REGEX.test(number)) {
    return { valid: false, error: 'Phone number must be in E.164 format (e.g. +14165551234)' };
  }
  return { valid: true };
}

export function isE164PlusOne(number: string): boolean {
  return validatePhoneNumber(number).valid;
}
