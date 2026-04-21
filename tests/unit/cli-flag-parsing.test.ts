// tests/unit/cli-flag-parsing.test.ts
import { describe, it, expect } from 'vitest';
import { parseCallFlags } from '../../src/cli/commands/parse-flags.js';

describe('parseCallFlags', () => {
  describe('defaults', () => {
    it('applies correct defaults when no options provided', () => {
      const result = parseCallFlags({});
      if ('exitCode' in result) throw new Error('Should not return error');

      expect(result.voice).toBe('alloy');
      expect(result.disclosure).toBe(false);
      expect(result.transcript).toBe(true);
      expect(result.recording).toBe(false);
      expect(result.maxDurationSeconds).toBe(1800);
      expect(result.greetingTimeoutSeconds).toBe(2.0);
      expect(result.postTurnSilenceSeconds).toBe(5);
      expect(result.captionMode).toBe('final');
      expect(result.backendTimeoutSeconds).toBe(15);
    });

    it('uses custom voice when provided', () => {
      const result = parseCallFlags({ voice: 'nova' });
      if ('exitCode' in result) throw new Error('Should not return error');
      expect(result.voice).toBe('nova');
    });
  });

  describe('--disclosure flag', () => {
    it('accepts "on" and sets disclosure to true', () => {
      const result = parseCallFlags({ disclosure: 'on' });
      if ('exitCode' in result) throw new Error('Should not return error');
      expect(result.disclosure).toBe(true);
    });

    it('accepts "off" and sets disclosure to false', () => {
      const result = parseCallFlags({ disclosure: 'off' });
      if ('exitCode' in result) throw new Error('Should not return error');
      expect(result.disclosure).toBe(false);
    });

    it('rejects invalid values', () => {
      const result = parseCallFlags({ disclosure: 'yes' });
      if (!('exitCode' in result)) throw new Error('Should return error');
      expect(result.exitCode).toBe(1);
      expect(result.message).toContain('Invalid --disclosure');
      expect(result.message).toContain('Must be "on" or "off"');
    });
  });

  describe('--transcript flag', () => {
    it('defaults to "on"', () => {
      const result = parseCallFlags({});
      if ('exitCode' in result) throw new Error('Should not return error');
      expect(result.transcript).toBe(true);
    });

    it('accepts "on" and sets transcript to true', () => {
      const result = parseCallFlags({ transcript: 'on' });
      if ('exitCode' in result) throw new Error('Should not return error');
      expect(result.transcript).toBe(true);
    });

    it('accepts "off" and sets transcript to false', () => {
      const result = parseCallFlags({ transcript: 'off' });
      if ('exitCode' in result) throw new Error('Should not return error');
      expect(result.transcript).toBe(false);
    });

    it('rejects invalid values', () => {
      const result = parseCallFlags({ transcript: 'maybe' });
      if (!('exitCode' in result)) throw new Error('Should return error');
      expect(result.exitCode).toBe(1);
      expect(result.message).toContain('Invalid --transcript');
    });
  });

  describe('--recording flag', () => {
    it('defaults to "off"', () => {
      const result = parseCallFlags({});
      if ('exitCode' in result) throw new Error('Should not return error');
      expect(result.recording).toBe(false);
    });

    it('accepts "on" and sets recording to true', () => {
      const result = parseCallFlags({ recording: 'on' });
      if ('exitCode' in result) throw new Error('Should not return error');
      expect(result.recording).toBe(true);
    });

    it('accepts "off" and sets recording to false', () => {
      const result = parseCallFlags({ recording: 'off' });
      if ('exitCode' in result) throw new Error('Should not return error');
      expect(result.recording).toBe(false);
    });

    it('rejects invalid values', () => {
      const result = parseCallFlags({ recording: 'true' });
      if (!('exitCode' in result)) throw new Error('Should return error');
      expect(result.exitCode).toBe(1);
      expect(result.message).toContain('Invalid --recording');
    });
  });

  describe('--max-duration-seconds flag', () => {
    it('defaults to 1800', () => {
      const result = parseCallFlags({});
      if ('exitCode' in result) throw new Error('Should not return error');
      expect(result.maxDurationSeconds).toBe(1800);
    });

    it('accepts valid integer in range', () => {
      const result = parseCallFlags({ maxDurationSeconds: '600' });
      if ('exitCode' in result) throw new Error('Should not return error');
      expect(result.maxDurationSeconds).toBe(600);
    });

    it('accepts minimum value 30', () => {
      const result = parseCallFlags({ maxDurationSeconds: '30' });
      if ('exitCode' in result) throw new Error('Should not return error');
      expect(result.maxDurationSeconds).toBe(30);
    });

    it('accepts maximum value 7200', () => {
      const result = parseCallFlags({ maxDurationSeconds: '7200' });
      if ('exitCode' in result) throw new Error('Should not return error');
      expect(result.maxDurationSeconds).toBe(7200);
    });

    it('rejects value below minimum', () => {
      const result = parseCallFlags({ maxDurationSeconds: '29' });
      if (!('exitCode' in result)) throw new Error('Should return error');
      expect(result.exitCode).toBe(1);
      expect(result.message).toContain('Invalid --max-duration-seconds');
      expect(result.message).toContain('Must be between 30 and 7200');
    });

    it('rejects value above maximum', () => {
      const result = parseCallFlags({ maxDurationSeconds: '7201' });
      if (!('exitCode' in result)) throw new Error('Should return error');
      expect(result.exitCode).toBe(1);
      expect(result.message).toContain('Must be between 30 and 7200');
    });

    it('rejects value well below minimum', () => {
      const result = parseCallFlags({ maxDurationSeconds: '10' });
      if (!('exitCode' in result)) throw new Error('Should return error');
      expect(result.exitCode).toBe(1);
      expect(result.message).toContain('Must be between 30 and 7200');
    });

    it('rejects non-integer value', () => {
      const result = parseCallFlags({ maxDurationSeconds: 'abc' });
      if (!('exitCode' in result)) throw new Error('Should return error');
      expect(result.exitCode).toBe(1);
      expect(result.message).toContain('Invalid --max-duration-seconds');
      expect(result.message).toContain('must be an integer');
    });

    it('coerces string to integer', () => {
      const result = parseCallFlags({ maxDurationSeconds: '120' });
      if ('exitCode' in result) throw new Error('Should not return error');
      expect(result.maxDurationSeconds).toBe(120);
      expect(typeof result.maxDurationSeconds).toBe('number');
    });
  });

  describe('--greeting-timeout-seconds flag', () => {
    it('defaults to 2.0', () => {
      const result = parseCallFlags({});
      if ('exitCode' in result) throw new Error('Should not return error');
      expect(result.greetingTimeoutSeconds).toBe(2.0);
    });

    it('accepts valid float in range', () => {
      const result = parseCallFlags({ greetingTimeoutSeconds: '3.5' });
      if ('exitCode' in result) throw new Error('Should not return error');
      expect(result.greetingTimeoutSeconds).toBe(3.5);
    });

    it('accepts minimum value 0', () => {
      const result = parseCallFlags({ greetingTimeoutSeconds: '0' });
      if ('exitCode' in result) throw new Error('Should not return error');
      expect(result.greetingTimeoutSeconds).toBe(0);
    });

    it('accepts maximum value 5', () => {
      const result = parseCallFlags({ greetingTimeoutSeconds: '5' });
      if ('exitCode' in result) throw new Error('Should not return error');
      expect(result.greetingTimeoutSeconds).toBe(5);
    });

    it('rejects value below minimum', () => {
      const result = parseCallFlags({ greetingTimeoutSeconds: '-0.1' });
      if (!('exitCode' in result)) throw new Error('Should return error');
      expect(result.exitCode).toBe(1);
      expect(result.message).toContain('Invalid --greeting-timeout-seconds');
      expect(result.message).toContain('Must be between 0 and 5');
    });

    it('rejects value above maximum', () => {
      const result = parseCallFlags({ greetingTimeoutSeconds: '5.1' });
      if (!('exitCode' in result)) throw new Error('Should return error');
      expect(result.exitCode).toBe(1);
      expect(result.message).toContain('Must be between 0 and 5');
    });

    it('rejects non-numeric value', () => {
      const result = parseCallFlags({ greetingTimeoutSeconds: 'xyz' });
      if (!('exitCode' in result)) throw new Error('Should return error');
      expect(result.exitCode).toBe(1);
      expect(result.message).toContain('Invalid --greeting-timeout-seconds');
      expect(result.message).toContain('must be a number');
    });

    it('coerces string to float', () => {
      const result = parseCallFlags({ greetingTimeoutSeconds: '1.5' });
      if ('exitCode' in result) throw new Error('Should not return error');
      expect(result.greetingTimeoutSeconds).toBe(1.5);
      expect(typeof result.greetingTimeoutSeconds).toBe('number');
    });
  });

  describe('--post-turn-silence-seconds flag', () => {
    it('defaults to 5', () => {
      const result = parseCallFlags({});
      if ('exitCode' in result) throw new Error('Should not return error');
      expect(result.postTurnSilenceSeconds).toBe(5);
    });

    it('accepts valid integer in range', () => {
      const result = parseCallFlags({ postTurnSilenceSeconds: '8' });
      if ('exitCode' in result) throw new Error('Should not return error');
      expect(result.postTurnSilenceSeconds).toBe(8);
    });

    it('accepts minimum value 1', () => {
      const result = parseCallFlags({ postTurnSilenceSeconds: '1' });
      if ('exitCode' in result) throw new Error('Should not return error');
      expect(result.postTurnSilenceSeconds).toBe(1);
    });

    it('accepts maximum value 15', () => {
      const result = parseCallFlags({ postTurnSilenceSeconds: '15' });
      if ('exitCode' in result) throw new Error('Should not return error');
      expect(result.postTurnSilenceSeconds).toBe(15);
    });

    it('rejects value below minimum', () => {
      const result = parseCallFlags({ postTurnSilenceSeconds: '0' });
      if (!('exitCode' in result)) throw new Error('Should return error');
      expect(result.exitCode).toBe(1);
      expect(result.message).toContain('Invalid --post-turn-silence-seconds');
      expect(result.message).toContain('Must be between 1 and 15');
    });

    it('rejects value above maximum', () => {
      const result = parseCallFlags({ postTurnSilenceSeconds: '16' });
      if (!('exitCode' in result)) throw new Error('Should return error');
      expect(result.exitCode).toBe(1);
      expect(result.message).toContain('Must be between 1 and 15');
    });

    it('rejects non-integer value', () => {
      const result = parseCallFlags({ postTurnSilenceSeconds: 'bad' });
      if (!('exitCode' in result)) throw new Error('Should return error');
      expect(result.exitCode).toBe(1);
      expect(result.message).toContain('Invalid --post-turn-silence-seconds');
      expect(result.message).toContain('must be an integer');
    });

    it('coerces string to integer', () => {
      const result = parseCallFlags({ postTurnSilenceSeconds: '10' });
      if ('exitCode' in result) throw new Error('Should not return error');
      expect(result.postTurnSilenceSeconds).toBe(10);
      expect(typeof result.postTurnSilenceSeconds).toBe('number');
    });
  });

  describe('--caption-mode flag', () => {
    it('defaults to "final"', () => {
      const result = parseCallFlags({});
      if ('exitCode' in result) throw new Error('Should not return error');
      expect(result.captionMode).toBe('final');
    });

    it('accepts "off"', () => {
      const result = parseCallFlags({ captionMode: 'off' });
      if ('exitCode' in result) throw new Error('Should not return error');
      expect(result.captionMode).toBe('off');
    });

    it('accepts "final"', () => {
      const result = parseCallFlags({ captionMode: 'final' });
      if ('exitCode' in result) throw new Error('Should not return error');
      expect(result.captionMode).toBe('final');
    });

    it('accepts "partial"', () => {
      const result = parseCallFlags({ captionMode: 'partial' });
      if ('exitCode' in result) throw new Error('Should not return error');
      expect(result.captionMode).toBe('partial');
    });

    it('rejects invalid values', () => {
      const result = parseCallFlags({ captionMode: 'live' });
      if (!('exitCode' in result)) throw new Error('Should return error');
      expect(result.exitCode).toBe(1);
      expect(result.message).toContain('Invalid --caption-mode');
      expect(result.message).toContain('Must be "off", "final", or "partial"');
    });

    it('rejects case-mismatched values', () => {
      const result = parseCallFlags({ captionMode: 'Final' });
      if (!('exitCode' in result)) throw new Error('Should return error');
      expect(result.exitCode).toBe(1);
      expect(result.message).toContain('Invalid --caption-mode');
    });
  });

  describe('--backend-timeout-seconds flag', () => {
    it('defaults to 15', () => {
      const result = parseCallFlags({});
      if ('exitCode' in result) throw new Error('Should not return error');
      expect(result.backendTimeoutSeconds).toBe(15);
    });

    it('accepts valid integer', () => {
      const result = parseCallFlags({ backendTimeoutSeconds: '30' });
      if ('exitCode' in result) throw new Error('Should not return error');
      expect(result.backendTimeoutSeconds).toBe(30);
    });

    it('rejects non-integer value', () => {
      const result = parseCallFlags({ backendTimeoutSeconds: 'invalid' });
      if (!('exitCode' in result)) throw new Error('Should return error');
      expect(result.exitCode).toBe(1);
      expect(result.message).toContain('Invalid --backend-timeout-seconds');
      expect(result.message).toContain('must be an integer');
    });

    it('coerces string to integer', () => {
      const result = parseCallFlags({ backendTimeoutSeconds: '20' });
      if ('exitCode' in result) throw new Error('Should not return error');
      expect(result.backendTimeoutSeconds).toBe(20);
      expect(typeof result.backendTimeoutSeconds).toBe('number');
    });
  });

  describe('type coercion', () => {
    it('converts all numeric string flags to numbers', () => {
      const result = parseCallFlags({
        maxDurationSeconds: '600',
        greetingTimeoutSeconds: '1.5',
        postTurnSilenceSeconds: '10',
        backendTimeoutSeconds: '20',
      });
      if ('exitCode' in result) throw new Error('Should not return error');

      expect(typeof result.maxDurationSeconds).toBe('number');
      expect(typeof result.greetingTimeoutSeconds).toBe('number');
      expect(typeof result.postTurnSilenceSeconds).toBe('number');
      expect(typeof result.backendTimeoutSeconds).toBe('number');
    });

    it('converts on/off string flags to booleans', () => {
      const result = parseCallFlags({
        disclosure: 'on',
        transcript: 'off',
        recording: 'on',
      });
      if ('exitCode' in result) throw new Error('Should not return error');

      expect(typeof result.disclosure).toBe('boolean');
      expect(typeof result.transcript).toBe('boolean');
      expect(typeof result.recording).toBe('boolean');
      expect(result.disclosure).toBe(true);
      expect(result.transcript).toBe(false);
      expect(result.recording).toBe(true);
    });
  });

  describe('combined flags', () => {
    it('parses multiple flags correctly', () => {
      const result = parseCallFlags({
        voice: 'shimmer',
        disclosure: 'on',
        transcript: 'off',
        recording: 'on',
        maxDurationSeconds: '900',
        greetingTimeoutSeconds: '3.0',
        postTurnSilenceSeconds: '7',
        captionMode: 'partial',
        backendTimeoutSeconds: '25',
      });
      if ('exitCode' in result) throw new Error('Should not return error');

      expect(result.voice).toBe('shimmer');
      expect(result.disclosure).toBe(true);
      expect(result.transcript).toBe(false);
      expect(result.recording).toBe(true);
      expect(result.maxDurationSeconds).toBe(900);
      expect(result.greetingTimeoutSeconds).toBe(3.0);
      expect(result.postTurnSilenceSeconds).toBe(7);
      expect(result.captionMode).toBe('partial');
      expect(result.backendTimeoutSeconds).toBe(25);
    });
  });
});
