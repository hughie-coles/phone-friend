export const DEFAULTS = {
  voice: 'alloy',
  disclosureEnabled: false,
  transcriptEnabled: true,
  recordingEnabled: false,
  maxDurationSeconds: 1800,
  greetingTimeoutSeconds: 2.0,
  postTurnSilenceSeconds: 5,
  captionMode: 'final' as const,
  backendTimeoutSeconds: 15,
  maxObjectiveLength: 500,
  maxRepairAttempts: 2,
} as const;
