import { describe, it, expect } from 'vitest';
import { PolicyEngine } from '../../src/backend/policy/policy-engine.js';

describe('PolicyEngine — allowlist mode off', () => {
  const engine = new PolicyEngine({ allowlistMode: false, recordingAllowed: true });

  it('allows any +1 number', () => {
    expect(engine.checkAllowlist('+14165551234')).toEqual({ allowed: true });
  });
});

describe('PolicyEngine — allowlist mode on', () => {
  const engine = new PolicyEngine({
    allowlistMode: true,
    allowlist: new Set(['+14165551234']),
    recordingAllowed: true,
  });

  it('allows listed number', () => {
    expect(engine.checkAllowlist('+14165551234')).toEqual({ allowed: true });
  });

  it('blocks unlisted number', () => {
    expect(engine.checkAllowlist('+19999999999')).toEqual({
      allowed: false,
      error: 'Destination number is not in the allowlist',
    });
  });
});

describe('PolicyEngine — recording policy', () => {
  it('allows recording when permitted', () => {
    const engine = new PolicyEngine({ allowlistMode: false, recordingAllowed: true });
    expect(engine.checkRecording(true)).toEqual({ allowed: true });
  });

  it('blocks recording when not permitted', () => {
    const engine = new PolicyEngine({ allowlistMode: false, recordingAllowed: false });
    expect(engine.checkRecording(true)).toEqual({
      allowed: false,
      error: 'Recording is not permitted by environment policy',
    });
  });

  it('allows recording=false even when policy forbids it', () => {
    const engine = new PolicyEngine({ allowlistMode: false, recordingAllowed: false });
    expect(engine.checkRecording(false)).toEqual({ allowed: true });
  });
});
