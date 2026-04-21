export const DEFAULTS = {
  voice: 'Xb7hH8MSUJpSbSDYk0k2', // ElevenLabs "Alice"
  disclosureEnabled: false,
  transcriptEnabled: true,
  recordingEnabled: false,
  maxDurationSeconds: 1800,
  greetingTimeoutSeconds: 2.0,
  postTurnSilenceSeconds: 3,
  captionMode: 'final' as const,
  backendTimeoutSeconds: 15,
  maxObjectiveLength: 500,
  maxRepairAttempts: 2,
} as const;
