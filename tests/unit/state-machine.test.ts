import { describe, it, expect } from 'vitest';
import {
  canTransition,
  transition,
  isTerminalState,
} from '../../src/backend/calls/state-machine.js';

describe('isTerminalState', () => {
  it('returns true for COMPLETED', () => expect(isTerminalState('COMPLETED')).toBe(true));
  it('returns true for FAILED', () => expect(isTerminalState('FAILED')).toBe(true));
  it('returns false for ACTIVE', () => expect(isTerminalState('ACTIVE')).toBe(false));
  it('returns false for VALIDATING', () => expect(isTerminalState('VALIDATING')).toBe(false));
});

describe('canTransition', () => {
  it('allows VALIDATING -> DIALING', () => expect(canTransition('VALIDATING', 'DIALING')).toBe(true));
  it('allows VALIDATING -> ANSWERED (inbound calls skip DIALING/RINGING)', () => expect(canTransition('VALIDATING', 'ANSWERED')).toBe(true));
  it('allows DIALING -> RINGING', () => expect(canTransition('DIALING', 'RINGING')).toBe(true));
  it('allows RINGING -> ANSWERED', () => expect(canTransition('RINGING', 'ANSWERED')).toBe(true));
  it('allows ANSWERED -> DISCLOSURE_PLAYING', () => expect(canTransition('ANSWERED', 'DISCLOSURE_PLAYING')).toBe(true));
  it('allows ANSWERED -> ACTIVE (disclosure off)', () => expect(canTransition('ANSWERED', 'ACTIVE')).toBe(true));
  it('allows DISCLOSURE_PLAYING -> ACTIVE', () => expect(canTransition('DISCLOSURE_PLAYING', 'ACTIVE')).toBe(true));
  it('allows ACTIVE -> COMPLETED', () => expect(canTransition('ACTIVE', 'COMPLETED')).toBe(true));
  it('allows ACTIVE -> FAILED', () => expect(canTransition('ACTIVE', 'FAILED')).toBe(true));
  it('allows early operator hangup: DIALING/RINGING/ANSWERED/DISCLOSURE_PLAYING -> COMPLETED', () => {
    expect(canTransition('DIALING', 'COMPLETED')).toBe(true);
    expect(canTransition('RINGING', 'COMPLETED')).toBe(true);
    expect(canTransition('ANSWERED', 'COMPLETED')).toBe(true);
    expect(canTransition('DISCLOSURE_PLAYING', 'COMPLETED')).toBe(true);
  });
  it('allows any non-terminal -> FAILED', () => {
    expect(canTransition('VALIDATING', 'FAILED')).toBe(true);
    expect(canTransition('DIALING', 'FAILED')).toBe(true);
    expect(canTransition('RINGING', 'FAILED')).toBe(true);
  });
  it('disallows COMPLETED -> anything', () => {
    expect(canTransition('COMPLETED', 'FAILED')).toBe(false);
    expect(canTransition('COMPLETED', 'ACTIVE')).toBe(false);
  });
  it('disallows skipping states', () => {
    expect(canTransition('VALIDATING', 'ACTIVE')).toBe(false);
    expect(canTransition('DIALING', 'ACTIVE')).toBe(false);
  });
});

describe('transition', () => {
  it('returns new state on valid transition', () => {
    expect(transition('VALIDATING', 'DIALING')).toBe('DIALING');
  });
  it('throws on invalid transition', () => {
    expect(() => transition('COMPLETED', 'ACTIVE')).toThrow('Invalid transition');
  });
});
