import type { CallState } from '../../shared/schema/events.js';

const VALID_TRANSITIONS: Record<CallState, CallState[]> = {
  VALIDATING: ['DIALING', 'FAILED'],
  DIALING: ['RINGING', 'FAILED'],
  RINGING: ['ANSWERED', 'FAILED'],
  ANSWERED: ['DISCLOSURE_PLAYING', 'ACTIVE', 'FAILED'],
  DISCLOSURE_PLAYING: ['ACTIVE', 'FAILED'],
  ACTIVE: ['COMPLETED', 'FAILED'],
  COMPLETED: [],
  FAILED: [],
};

export function isTerminalState(state: CallState): boolean {
  return state === 'COMPLETED' || state === 'FAILED';
}

export function canTransition(from: CallState, to: CallState): boolean {
  return VALID_TRANSITIONS[from]?.includes(to) ?? false;
}

export function transition(current: CallState, next: CallState): CallState {
  if (!canTransition(current, next)) {
    throw new Error(`Invalid transition: ${current} -> ${next}`);
  }
  return next;
}
