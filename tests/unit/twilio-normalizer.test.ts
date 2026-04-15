// tests/unit/twilio-normalizer.test.ts
import { describe, it, expect } from 'vitest';
import { normalizeTwilioStatus } from '../../src/backend/telephony/twilio/twilio-normalizer.js';

describe('normalizeTwilioStatus', () => {
  it('maps in-progress to answered', () => {
    expect(normalizeTwilioStatus('in-progress')).toEqual({ type: 'answered' });
  });

  it('maps ringing to ringing', () => {
    expect(normalizeTwilioStatus('ringing')).toEqual({ type: 'ringing' });
  });

  it('maps busy to busy', () => {
    expect(normalizeTwilioStatus('busy')).toEqual({ type: 'busy' });
  });

  it('maps no-answer to no_answer', () => {
    expect(normalizeTwilioStatus('no-answer')).toEqual({ type: 'no_answer' });
  });

  it('maps completed to completed', () => {
    expect(normalizeTwilioStatus('completed')).toEqual({ type: 'completed' });
  });

  it('maps failed to failed with message', () => {
    expect(normalizeTwilioStatus('failed', 'Something went wrong')).toEqual({
      type: 'failed',
      message: 'Something went wrong',
    });
  });

  it('maps failed without message', () => {
    expect(normalizeTwilioStatus('failed')).toEqual({ type: 'failed' });
  });

  it('returns undefined for unknown statuses', () => {
    expect(normalizeTwilioStatus('queued')).toBeUndefined();
    expect(normalizeTwilioStatus('initiated')).toBeUndefined();
  });
});
