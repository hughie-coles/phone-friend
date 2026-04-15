import { describe, it, expect } from 'vitest';
import { callRequestSchema } from '../../src/backend/api/validation/call-request.js';

describe('callRequestSchema', () => {
  const valid = {
    destination: '+14165551234',
    from: '+14165550000',
    voice: 'alloy',
    objective: 'Ask if they want a demo.',
    disclosure: false,
    transcript: true,
    recording: false,
    max_duration_seconds: 1800,
    greeting_timeout_seconds: 2,
    post_turn_silence_seconds: 5,
    caption_mode: 'final',
  };

  it('accepts valid request', () => {
    expect(() => callRequestSchema.parse(valid)).not.toThrow();
  });

  it('rejects missing objective', () => {
    expect(() => callRequestSchema.parse({ ...valid, objective: '' })).toThrow();
  });

  it('rejects objective over 500 chars', () => {
    expect(() => callRequestSchema.parse({ ...valid, objective: 'x'.repeat(501) })).toThrow();
  });

  it('rejects invalid destination', () => {
    expect(() => callRequestSchema.parse({ ...valid, destination: '4165551234' })).toThrow();
  });

  it('rejects non-+1 destination', () => {
    expect(() => callRequestSchema.parse({ ...valid, destination: '+447911123456' })).toThrow();
  });

  it('rejects max_duration_seconds below 30', () => {
    expect(() => callRequestSchema.parse({ ...valid, max_duration_seconds: 29 })).toThrow();
  });

  it('rejects max_duration_seconds above 7200', () => {
    expect(() => callRequestSchema.parse({ ...valid, max_duration_seconds: 7201 })).toThrow();
  });

  it('rejects invalid caption_mode', () => {
    expect(() => callRequestSchema.parse({ ...valid, caption_mode: 'live' })).toThrow();
  });
});
