// src/backend/telephony/twilio/twilio-normalizer.ts
import type { TelephonyCallEvent } from '../../telephony-adapter.js';

export function normalizeTwilioStatus(
  status: string,
  errorMessage?: string,
): TelephonyCallEvent | undefined {
  switch (status) {
    case 'ringing':     return { type: 'ringing' };
    case 'in-progress': return { type: 'answered' };
    case 'busy':        return { type: 'busy' };
    case 'no-answer':   return { type: 'no_answer' };
    case 'completed':   return { type: 'completed' };
    case 'failed':      return errorMessage ? { type: 'failed', message: errorMessage } : { type: 'failed' };
    default:            return undefined;
  }
}
