// src/cli/commands/parse-flags.ts
import { DEFAULTS } from '../../shared/constants/defaults.js';

export interface CallCommandOptions {
  from?: string;
  voice?: string;
  promptFile?: string;
  objective?: string;
  disclosure?: string;
  transcript?: string;
  recording?: string;
  maxDurationSeconds?: string;
  greetingTimeoutSeconds?: string;
  postTurnSilenceSeconds?: string;
  captionMode?: string;
  backendTimeoutSeconds?: string;
}

export interface ParsedCallFlags {
  voice: string;
  disclosure: boolean;
  transcript: boolean;
  recording: boolean;
  maxDurationSeconds: number;
  greetingTimeoutSeconds: number;
  postTurnSilenceSeconds: number;
  captionMode: 'off' | 'final' | 'partial';
  backendTimeoutSeconds: number;
}

export interface FlagParseError {
  message: string;
  exitCode: number;
}

/**
 * Parse and validate CLI flags for the call command.
 * Returns either the parsed flags or an error object.
 */
export function parseCallFlags(opts: CallCommandOptions): ParsedCallFlags | FlagParseError {
  // Parse voice (simple string, defaults to 'alloy')
  const voice = opts.voice ?? process.env.PHONE_FRIEND_DEFAULT_VOICE ?? DEFAULTS.voice;

  // Parse and validate disclosure
  const disclosureRaw = opts.disclosure ?? process.env.PHONE_FRIEND_DISCLOSURE_DEFAULT ?? 'off';
  if (disclosureRaw !== 'on' && disclosureRaw !== 'off') {
    return {
      exitCode: 1,
      message: `Invalid --disclosure: "${disclosureRaw}". Must be "on" or "off"`,
    };
  }
  const disclosure = disclosureRaw === 'on';

  // Parse and validate transcript
  const transcriptRaw = opts.transcript ?? 'on';
  if (transcriptRaw !== 'on' && transcriptRaw !== 'off') {
    return {
      exitCode: 1,
      message: `Invalid --transcript: "${transcriptRaw}". Must be "on" or "off"`,
    };
  }
  const transcript = transcriptRaw === 'on';

  // Parse and validate recording
  const recordingRaw = opts.recording ?? 'off';
  if (recordingRaw !== 'on' && recordingRaw !== 'off') {
    return {
      exitCode: 1,
      message: `Invalid --recording: "${recordingRaw}". Must be "on" or "off"`,
    };
  }
  const recording = recordingRaw === 'on';

  // Parse and validate max-duration-seconds
  const maxDurationSeconds = parseInt(opts.maxDurationSeconds ?? String(DEFAULTS.maxDurationSeconds));
  if (isNaN(maxDurationSeconds)) {
    return {
      exitCode: 1,
      message: 'Invalid --max-duration-seconds: must be an integer',
    };
  }
  if (maxDurationSeconds < 30 || maxDurationSeconds > 7200) {
    return {
      exitCode: 1,
      message: `Invalid --max-duration-seconds: ${maxDurationSeconds}. Must be between 30 and 7200`,
    };
  }

  // Parse and validate greeting-timeout-seconds
  const greetingTimeoutSeconds = parseFloat(opts.greetingTimeoutSeconds ?? String(DEFAULTS.greetingTimeoutSeconds));
  if (isNaN(greetingTimeoutSeconds)) {
    return {
      exitCode: 1,
      message: 'Invalid --greeting-timeout-seconds: must be a number',
    };
  }
  if (greetingTimeoutSeconds < 0 || greetingTimeoutSeconds > 5) {
    return {
      exitCode: 1,
      message: `Invalid --greeting-timeout-seconds: ${greetingTimeoutSeconds}. Must be between 0 and 5`,
    };
  }

  // Parse and validate post-turn-silence-seconds
  const postTurnSilenceSeconds = parseInt(opts.postTurnSilenceSeconds ?? String(DEFAULTS.postTurnSilenceSeconds));
  if (isNaN(postTurnSilenceSeconds)) {
    return {
      exitCode: 1,
      message: 'Invalid --post-turn-silence-seconds: must be an integer',
    };
  }
  if (postTurnSilenceSeconds < 1 || postTurnSilenceSeconds > 15) {
    return {
      exitCode: 1,
      message: `Invalid --post-turn-silence-seconds: ${postTurnSilenceSeconds}. Must be between 1 and 15`,
    };
  }

  // Parse and validate caption-mode
  const captionMode = opts.captionMode ?? DEFAULTS.captionMode;
  if (captionMode !== 'off' && captionMode !== 'final' && captionMode !== 'partial') {
    return {
      exitCode: 1,
      message: `Invalid --caption-mode: "${captionMode}". Must be "off", "final", or "partial"`,
    };
  }

  // Parse and validate backend-timeout-seconds
  const backendTimeoutSeconds = parseInt(opts.backendTimeoutSeconds ?? String(DEFAULTS.backendTimeoutSeconds));
  if (isNaN(backendTimeoutSeconds)) {
    return {
      exitCode: 1,
      message: 'Invalid --backend-timeout-seconds: must be an integer',
    };
  }

  return {
    voice,
    disclosure,
    transcript,
    recording,
    maxDurationSeconds,
    greetingTimeoutSeconds,
    postTurnSilenceSeconds,
    captionMode,
    backendTimeoutSeconds,
  };
}
