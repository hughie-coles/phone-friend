import type { CallState } from '../../shared/schema/events.js';

const VALID_TRANSITIONS: Record<CallState, CallState[]> = {
  VALIDATING: ['DIALING', 'ANSWERED', 'FAILED'],
  DIALING: ['RINGING', 'COMPLETED', 'FAILED'],
  RINGING: ['ANSWERED', 'COMPLETED', 'FAILED'],
  ANSWERED: ['DISCLOSURE_PLAYING', 'ACTIVE', 'COMPLETED', 'FAILED'],
  DISCLOSURE_PLAYING: ['ACTIVE', 'COMPLETED', 'FAILED'],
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
